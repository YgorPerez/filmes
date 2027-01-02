// Launch and first command on the phone (#4425). The device side, which
// launches the app, touches the screen, records it and reads the frame logs,
// is phone-latency-run.ts. This file holds what can be proved without a
// device. What the TV's measure already does (#4407: summaries, the run log,
// frames to presentations) comes from tv-latency.ts.
import { OVERLAY, readOverlay } from './tv-latency.ts'

/** Whether a target was reached: `open` when nothing was measured. */
type Verdict = 'met' | 'missed' | 'open'

const AVERAGE_MS = 1000 / 165
const LOW_MS = 1000 / 60
const round = (value: number) => Math.round(value * 100) / 100

/** The spec's computational targets (#4418) over frame costs in ms: a mean at
 * or under 1000/165 ms, and the mean of the slowest ceil(N × 1%) at or under
 * 1000/60 ms. Compared unrounded; the means come back to 0.01 ms. */
export function frameTargets(costs: number[]) {
  if (costs.length === 0)
    return {
      frames: 0,
      mean: undefined,
      tail: 0,
      tailMean: undefined,
      average: 'open' as Verdict,
      low: 'open' as Verdict,
    }
  const sorted = [...costs].sort((a, b) => b - a)
  const tail = Math.ceil(costs.length * 0.01)
  const mean = costs.reduce((sum, each) => sum + each, 0) / costs.length
  const tailMean =
    sorted.slice(0, tail).reduce((sum, each) => sum + each, 0) / tail
  return {
    frames: costs.length,
    mean: round(mean),
    tail,
    tailMean: round(tailMean),
    average: (mean <= AVERAGE_MS ? 'met' : 'missed') as Verdict,
    low: (tailMean <= LOW_MS ? 'met' : 'missed') as Verdict,
  }
}

/** One frame from `dumpsys gfxinfo <package> framestats`, in ms. `ui`: the
 * UI thread from input to handing the frame over; `render`: the RenderThread
 * from taking it to done, less the waits for a buffer; `cost`: the two added,
 * which run one after the other within a frame. Both are wall time on their
 * thread, so preemption counts as work: an upper bound of the CPU the frame
 * took, without the JS thread. `gpuAfterSwap`: how long the GPU went on after
 * the RenderThread submitted, a wait more than a measure of GPU work.
 * `elapsed`: from the intended vsync to done. */
type FrameStat = {
  start: number
  ui: number
  render: number
  cost: number
  gpuAfterSwap: number
  elapsed: number
}

/** Every frame of every framestats dump in `log`, each once, in order; frames
 * with a flag (a first draw, a skipped frame) only counted. */
export function readFrameStats(log: string) {
  const frames = new Map<number, FrameStat>()
  const flaggedAt = new Set<number>()
  let columns: string[] | undefined
  for (const line of log.split('\n').map((each) => each.trim())) {
    if (line.startsWith('Flags,')) {
      columns = line.split(',')
      continue
    }
    if (line.startsWith('---PROFILEDATA---')) {
      columns = undefined
      continue
    }
    if (!columns || !/^\d+,/.test(line)) continue
    const values = line.split(',')
    const at = (name: string) =>
      Number(values[columns!.indexOf(name)] ?? 0) / 1e6
    const start = round(at('IntendedVsync'))
    if (at('Flags') !== 0) {
      flaggedAt.add(start)
      continue
    }
    // Read while still being drawn, it keeps the end of an older frame.
    if (at('FrameCompleted') < at('SyncStart')) continue
    const ui = at('SyncQueued') - at('HandleInputStart')
    const render =
      at('FrameCompleted') -
      at('SyncStart') -
      at('DequeueBufferDuration') -
      at('QueueBufferDuration')
    frames.set(start, {
      start,
      ui: round(ui),
      render: round(render),
      cost: round(ui + render),
      gpuAfterSwap: round(Math.max(0, at('GpuCompleted') - at('SwapBuffers'))),
      elapsed: round(at('FrameCompleted') - at('IntendedVsync')),
    })
  }
  return {
    frames: [...frames.values()].sort((a, b) => a.start - b.start),
    flagged: flaggedAt.size,
  }
}

type Touch = { action: 'down' | 'up'; x: number; y: number; at: number }

/** The toucher's touches, monotonic ms. */
export function readTouches(log: string): Touch[] {
  return log.split('\n').flatMap((line) => {
    const words = line.trim().split(' ')
    if (words[0] !== 'touch') return []
    return [
      {
        action: words[1] === 'down' ? 'down' : 'up',
        x: Number(words[2]),
        y: Number(words[3]),
        at: Number(words[4]) / 1e6,
      } satisfies Touch,
    ]
  })
}

/** Each reading of the app's threads: when it began (monotonic ms) and the
 * CPU each name had run until then, in ms, threads of one name added. */
export function readThreads(log: string) {
  const readings: { at: number; threads: Record<string, number> }[] = []
  let current: Record<string, number> | undefined
  for (const line of log.split('\n').map((each) => each.trim())) {
    const words = line.split(' ')
    if (words[0] === 'exec-begin') {
      current = undefined
      const at = Number(words[1]) / 1e6
      const next: Record<string, number> = {}
      readings.push({ at, threads: next })
      current = next
    } else if (words[0] === 'thread' && current) {
      const name = words.slice(2).join(' ')
      current[name] = (current[name] ?? 0) + Number(words[1]) / 1e6
    }
  }
  return readings
    .filter((each) => Object.keys(each.threads).length > 0)
    .map(({ at, threads }) => ({
      at,
      threads: Object.fromEntries(
        Object.entries(threads).map(([name, ms]) => [name, round(ms)]),
      ),
    }))
}

/** Under this mean difference in gray levels, two regions show the same
 * thing: the recorder's compression stays well below it between still
 * frames (as on the TV, tv-latency.ts). */
export const SAME = 3

/** One recorded frame of a trial: when the recorder composed it, the app
 * presentation matched to it (monotonic ms), how far the region of the
 * command is from the trial's first frame and its last, and how far the
 * whole screen is from its last. */
type Look = {
  at: number
  present: number | undefined
  toStart: number
  toEnd: number
  whole: number
}

const when = (look: Look | undefined, from: number) =>
  look && (look.present ?? look.at) - from

/** After `from`, the first frame from which every frame shows the whole
 * screen as it ends. */
function settledLook(after: Look[]) {
  let first: Look | undefined
  for (const each of after)
    first = each.whole <= SAME ? (first ?? each) : undefined
  return first
}

/** When the tap that went down at `down` showed where it went, from the
 * trial's frames in order: the region of the command as it ends, which it
 * was not at the start. A screen that ends as it began ignored the tap. */
export function judgeTap(down: number, looks: Look[]) {
  const start = looks.filter((each) => each.at < down).at(-1)
  const after = looks.filter((each) => each.at >= down)
  if (!start || start.toEnd <= SAME)
    return {
      verdict: 'ignored' as const,
      answered: undefined,
      settled: undefined,
      firstChange: undefined,
    }
  return {
    verdict: 'answered' as const,
    answered: when(
      after.find((each) => each.toEnd <= SAME && each.toStart > SAME),
      down,
    ),
    settled: when(settledLook(after), down),
    firstChange: when(
      after.find((each) => each.toStart > SAME),
      down,
    ),
  }
}

/** From `am start` at `at`: the first frame of the app, the tabs drawn as
 * they end, and the whole screen settled. */
export function launchSettled(at: number, looks: Look[]) {
  const after = looks.filter((each) => each.at >= at)
  return {
    firstFrame: when(
      after.find((each) => each.toStart > SAME),
      at,
    ),
    drawn: when(
      after.find((each) => each.toEnd <= SAME),
      at,
    ),
    settled: when(settledLook(after), at),
  }
}

/** The recorder writes a square, `screenrecord --bugreport --size
 * 1200x1200`: the screen in the middle at half its 1080 x 2400, and its clock
 * overlay on the black band to the left, clear of the status bar's own clock. */
export const RECORDING = { size: 1200, contentLeft: 330 }
/** The longest video `screenrecord` makes, in seconds. */
export const RECORDER_LIMIT_S = 180
/** Where the phone keeps the video until it is pulled. */
export const VIDEO = '/sdcard/phone-latency.mp4'
/** Ends on the phone what a tool that was cut left running there, and removes
 * its video. In brackets, so that no pattern finds its own shell. */
export const STOP_TOUCHER = "pkill -f '[P]honeTouch'; true"
export const STOP_RECORDER = `pkill -INT -f '[s]creenrecord .*${VIDEO}'; rm -f ${VIDEO}; true`
/** The overlay drawn at 1200 wide is the TV's at 960 (tv-latency.ts) scaled
 * by 1.25: this crop, brought down to the TV's strip, reads with its digits. */
export const OVERLAY_CROP = { width: 250, height: 30 }

/** One input pixel's share of each output pixel along an axis of `from`
 * pixels brought down to `to`: an area average. */
function shares(from: number, to: number) {
  const step = from / to
  return Array.from({ length: to }, (_, out) => {
    const begin = out * step
    const end = begin + step
    const parts: [number, number][] = []
    for (let at = Math.floor(begin); at < end; at++)
      parts.push([at, (Math.min(end, at + 1) - Math.max(begin, at)) / step])
    return parts
  })
}
const ACROSS = shares(OVERLAY_CROP.width, OVERLAY.width)
const DOWN = shares(OVERLAY_CROP.height, OVERLAY.height)

/** The time in the recorder's overlay of one frame, from the `OVERLAY_CROP`
 * at its top left, one byte of gray a pixel; none when a digit cannot be
 * read. */
export function phoneOverlay(crop: Uint8Array) {
  const strip = new Uint8Array(OVERLAY.width * OVERLAY.height)
  DOWN.forEach((rows, y) =>
    ACROSS.forEach((columns, x) => {
      let sum = 0
      for (const [row, down] of rows)
        for (const [column, across] of columns)
          sum += (crop[row * OVERLAY_CROP.width + column] ?? 0) * down * across
      strip[y * OVERLAY.width + x] = Math.round(sum)
    }),
  )
  return readOverlay(strip)
}
/** The screen as the trials see it, cropped from the recording: one byte of
 * gray a pixel. */
export const SCREEN = { width: 540, height: 1200 }

export type Region = { x: number; y: number; w: number; h: number }

/** Tiles of about a tab's icon: one changed icon is a large part of its tile
 * and next to nothing of the whole screen. */
const TILE = 30

/** How far apart two frames are in a region: the mean gray difference of
 * its most different tile. */
export function regionDistance(a: Uint8Array, b: Uint8Array, region: Region) {
  let most = 0
  for (let top = region.y; top < region.y + region.h; top += TILE)
    for (let left = region.x; left < region.x + region.w; left += TILE) {
      const bottom = Math.min(top + TILE, region.y + region.h)
      const right = Math.min(left + TILE, region.x + region.w)
      let sum = 0
      for (let row = top; row < bottom; row++)
        for (let column = left; column < right; column++) {
          const at = row * SCREEN.width + column
          sum += Math.abs((a[at] ?? 0) - (b[at] ?? 0))
        }
      most = Math.max(most, sum / ((bottom - top) * (right - left)))
    }
  return most
}

/** The tabs' centres on the 1080 x 2400 screen, in the order of the bar. */
const TABS = {
  today: { x: 108, y: 2250 },
  explore: { x: 324, y: 2250 },
  sessions: { x: 540, y: 2250 },
  friends: { x: 756, y: 2250 },
  you: { x: 972, y: 2250 },
} as const
type Tab = keyof typeof TABS

/** A finger's tap lasts about this long. */
const PRESS_MS = 50
/** From the launch's first frame (when `am start -W` returns) to the first
 * tap: about when the tabs show on a cold launch. */
const FIRST_AFTER_MS = 1500
/** From a tap to the readings of its frames: at 120 Hz SurfaceFlinger keeps
 * the last 127, about a second of steady motion. */
const TRIAL_MS = 1200
/** Between readings while the app opens. */
const LAUNCH_READ_MS = 700

/** Sobre o Finder on Entrar, the screen of a phone that is not signed in. */
const ABOUT = { x: 194, y: 1808 }
const BACK_KEY = 4
/** The class, which a build under another package keeps. */
export const MAIN = 'cloud.temestudo.finder.MainActivity'

/** Signed in, the app opens on Início with its tabs; signed out, on Entrar. */
export type Profile = 'signed-in' | 'signed-out'

/** What closes a trial, as the toucher's lines: the presentations of the
 * layer of the app's `activity`, its frame stats and its threads' CPU. */
export function readings(app: string, activity = 'MainActivity') {
  const layer = `$(dumpsys SurfaceFlinger --list | sed -n "s/^RequestedLayerState{\\(${app.replaceAll('.', '\\.')}\\/[^ ]*${activity}#[0-9]*\\) parentId.*/\\1/p" | tail -1)`
  // Shell builtins only: a process for each of the app's hundred threads
  // took 1.6 s a reading.
  const threads = `for t in /proc/$(pidof ${app})/task/*; do read run rest < $t/schedstat; read name < $t/comm; echo thread $run $name; done`
  return {
    threads,
    reads: [
      `exec dumpsys SurfaceFlinger --latency "${layer}"`,
      `exec dumpsys gfxinfo ${app} framestats`,
      `exec ${threads}`,
    ],
  }
}

/** What has to be on the phone's screen before a script touches it: the tab
 * bar of `app`, with the face of the profile `name` in Você. A picker, an error
 * page, another app or another person's profile has none. `pattern` reads a
 * `uiautomator` dump; `command` is what the device runs, and fails otherwise. */
export function profileGuard(app: string, name: string | undefined) {
  if (!name || !/^[\p{L}\d ]+$/u.test(name))
    throw new Error('Say whose profile the phone has open: --profile <name>')
  const inApp = `package="${app.replaceAll('.', '[.]')}"`
  const pattern =
    `resource-id="menu/you"[^>]*${inApp}.*` +
    `${inApp}[^>]*content-desc="${name}"[^>]*bounds="\\[939,2190\\]\\[1005,2256\\]"`
  return { pattern, command: untilSeen(`grep -qE '${pattern}' ${SEEN}`) }
}

/** Fails when another window is in front: another app, or the system's, like
 * the notifications. It runs between two trials; the toucher itself asks for
 * the app right before each input, after a `front` line. */
export const frontGuard = (app: string) =>
  `guard dumpsys window | grep -q 'mCurrentFocus=.* ${app.replaceAll('.', '[.]')}/'`

/** Whether the app is gone from the phone, or crashed or hung since `since`, a
 * time of the phone's own clock in ms: the home screen is then in front, as
 * when another app comes over it. */
export function appDied(
  shell: (command: string) => string,
  app: string,
  since: number,
) {
  if (!shell(`pidof ${app}; true`).trim()) return true
  return shell(
    `logcat -b events -d -T ${(since / 1000).toFixed(3)} -s am_crash am_anr`,
  )
    .split('\n')
    .some((line) => /am_(crash|anr)/.test(line) && line.includes(`,${app},`))
}

const SEEN = '/data/local/tmp/phoneguard.xml'
/** Reads the screen up to three times, until `test` passes on it. */
const untilSeen = (test: string) =>
  `for i in 1 2 3; do rm -f ${SEEN}; uiautomator dump ${SEEN} >/dev/null 2>&1; ` +
  `if ${test}; then rm -f ${SEEN}; exit 0; fi; sleep 1; done; exit 3`

/** Says which tab the screen ends on, as the tool reads it back: the bar that
 * comes, or its icons, looks like an answer to a tap that was lost (#5054). */
const tellTab =
  `exec uiautomator dump ${SEEN} >/dev/null 2>&1; echo "ends on` +
  ` $(grep -oE 'resource-id="menu/[a-z]+"[^>]*selected="true"' ${SEEN}` +
  ` | sed 's/.*menu.//;s/".*//')"; rm -f ${SEEN}`
const readTab = (text: string) => /^ends on ([a-z]+)$/m.exec(text)?.[1]

export function confirmFirstTap(
  trial: Record<string, unknown>,
  text: string,
  early: string | undefined,
): Record<string, unknown> {
  if (early === undefined || trial.kind !== 'first') return trial
  const ends = readTab(text)
  if (ends && trial.target === ends) return { ...trial, ends }
  return {
    ...trial,
    ...(ends
      ? { ends, verdict: 'ignored' }
      : { verdict: 'inconclusive', reason: 'missing-final-tab' }),
    answered: undefined,
    answeredEarliest: undefined,
  }
}

/** What has to be on the screen before a script touches `point` for `words`:
 * that text or description, in `app`, with the point inside it. A page that
 * left by itself, or stopped somewhere else, has none there. `pattern` finds
 * the node in a dump, up to its bounds. */
export function wordsGuard(
  app: string,
  words: string,
  point: { x: number; y: number },
) {
  if (!/^[\p{L}\d ]+$/u.test(words))
    throw new Error(`a guard cannot look for ${JSON.stringify(words)}`)
  return nodeGuard(app, words, point)
}

/** The play button of a title nobody is in the middle of: not begun, or left
 * within its first five minutes, as this route's own runs leave it. */
export const playGuard = (app: string, point: { x: number; y: number }) =>
  nodeGuard(
    app,
    '(Assistir neste celular|Continuar de [0-4]:[0-5][0-9]( [^"0-9]* [0-9]+p)?)',
    point,
  )

function nodeGuard(
  app: string,
  words: string,
  point: { x: number; y: number },
) {
  const inApp = `package="${app.replaceAll('.', '[.]')}"`
  const pattern =
    `(text="${words}"[^>]*${inApp}|${inApp}[^>]*content-desc="${words}")` +
    `[^>]*bounds="\\[[0-9]+,[0-9]+\\]\\[[0-9]+,[0-9]+\\]"`
  const inside =
    `grep -oE '${pattern}' ${SEEN} | sed 's/.*bounds="//' | tr -c '0-9\\n' ' ' | ` +
    `( while read l t r b; do [ $l -le ${point.x} ] && [ $r -ge ${point.x} ] && ` +
    `[ $t -le ${point.y} ] && [ $b -ge ${point.y} ] && exit 0; done; exit 1 )`
  return { pattern, command: untilSeen(inside) }
}

/** The toucher's script for one launch of the app, cold or warm: what each
 * trial does, marked with its kind and what it aims at. Signed in, from
 * Início: the tabs in turn, then flings. Signed out, from Entrar: Sobre o
 * Finder and Back. */
export function phonePlan(
  app: string,
  launch: 'cold' | 'warm',
  profile: Profile = 'signed-in',
  name?: string,
  /** One tap this many ms after the launch's first frame, and nothing else.
   * Whose profile is open takes seconds to read: a whole run goes first. */
  early?: number,
) {
  const { reads, threads } = readings(app)
  const lines = ['clock']
  let index = 0
  const mark = (kind: string, target: string) =>
    lines.push(`mark trial ${index++} ${kind} ${target}`)
  const read = () => lines.push(...reads)
  const tap = (kind: string, tab: Tab) => {
    const { x, y } = TABS[tab]
    mark(kind, tab)
    lines.push(`down ${x} ${y}`, `wait ${PRESS_MS}`, `up ${x} ${y}`)
    lines.push(`wait ${TRIAL_MS - PRESS_MS}`)
    read()
    lines.push(frontGuard(app), 'clock')
  }
  if (launch === 'cold')
    lines.push('key 3', 'wait 1000', `exec am force-stop ${app}`, 'wait 1500')
  else lines.push('key 3', 'wait 2500')
  lines.push(`exec ${threads}`, `exec dumpsys gfxinfo ${app} reset`)
  mark('launch', profile === 'signed-in' ? 'tabs' : 'entrar')
  lines.push(`exec am start -W -n ${app}/${MAIN}`)
  if (early !== undefined) {
    lines.push(`front ${app}`, `wait ${early}`)
    tap('first', 'explore')
    lines.push(`wait ${TRIAL_MS}`)
    read()
    lines.push(tellTab)
    return lines.join('\n') + '\n'
  }
  for (
    let waited = 0;
    waited + LAUNCH_READ_MS <= FIRST_AFTER_MS;
    waited += LAUNCH_READ_MS
  ) {
    lines.push(`wait ${LAUNCH_READ_MS}`)
    read()
  }
  if (profile === 'signed-out') {
    lines.push(`front ${app}`)
    const settle = () => {
      lines.push(`wait ${TRIAL_MS}`)
      read()
      lines.push('clock')
    }
    for (let round = 0; round < 8; round++) {
      mark(round === 0 ? 'first' : 'tap', 'about')
      lines.push(
        `down ${ABOUT.x} ${ABOUT.y}`,
        `wait ${PRESS_MS}`,
        `up ${ABOUT.x} ${ABOUT.y}`,
      )
      lines.push(`wait ${TRIAL_MS - PRESS_MS}`)
      read()
      lines.push('clock')
      mark('back', 'entrar')
      lines.push(`key ${BACK_KEY}`)
      settle()
    }
    return lines.join('\n') + '\n'
  }
  lines.push(
    `guard ${profileGuard(app, name).command}`,
    `front ${app}`,
    'wait 1000',
  )
  tap('first', 'explore')
  for (let round = 0; round < 3; round++)
    for (const tab of [
      'today',
      'explore',
      'sessions',
      'friends',
      'you',
    ] as const)
      tap('tap', tab)
  tap('tap', 'today')
  // Flings on Início: down the page and back, for the frame cost in motion.
  for (const [from, to] of [
    [1800, 600],
    [1800, 600],
    [600, 1800],
    [600, 1800],
  ] as const) {
    mark('fling', 'today')
    lines.push(`down 540 ${from}`)
    for (let step = 1; step <= 12; step++)
      lines.push(
        'wait 8',
        `move 540 ${Math.round(from + ((to - from) * step) / 12)}`,
      )
    lines.push(`up 540 ${to}`, `wait ${TRIAL_MS}`)
    read()
    lines.push(frontGuard(app), 'clock')
  }
  return lines.join('\n') + '\n'
}

/** What the trials look at, on the recorded frame: the tab bar, where a tab
 * shows it was chosen, the heading of a page, and the whole app below the
 * status bar, whose clock changes on its own. */
export const REGIONS = {
  tabs: { x: 0, y: 1080, w: 540, h: 85 },
  /** Signed out: the page's heading, which names the page, above anything
   * that arrives later from the network (Sobre o Finder's update check). */
  header: { x: 0, y: 40, w: 540, h: 260 },
  app: { x: 0, y: 40, w: 540, h: 1140 },
} satisfies Record<string, Region>

/** The widest stretch with no app presentation from `from` (an input) to
 * `to` (the screen at rest), in ms: a freeze, which frame costs cannot show
 * because no frame was drawn. */
export function longestGap(presents: number[], from: number, to: number) {
  const inside = presents.filter((each) => each > from && each <= to)
  let previous = from
  let widest = 0
  for (const each of [...inside, to]) {
    widest = Math.max(widest, each - previous)
    previous = each
  }
  return round(widest)
}
