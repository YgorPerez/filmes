// Any TV screen, not only Início's fixed spot (#4407 knows only that): when
// a key's command first shows, and when the screen comes to rest, judged
// against the settled frames before and after the key (#4418). The device
// side is tv-latency-run.ts.
import { SAME, type Moment } from './tv-latency.ts'

/** One recorded frame of a trial, both times monotonic in ms. `start` and
 * `end`: how far the watched part of the frame is from the settled frame
 * before the key and from the one the trial ends on; `response`: how far the
 * part that shows the command (a menu item, a tab, a letter) is from the
 * end. Each is the largest of its tiles' mean gray differences. */
export type ScreenLook = {
  at: number
  present?: number | undefined
  start: number
  end: number
  response: number
}

export type ScreenTrial = {
  /** `unchanged`: the screen ended as it began, so the command never showed.
   * `missing`: the part that shows the command never reached its end. */
  verdict: 'answered' | 'unchanged' | 'missing'
  /** The first frame unlike the one before the key. */
  firstChange?: Moment
  /** The first frame whose command part looks as it ends: the response. */
  response?: Moment
  /** The first frame from which the whole watched part stays as it ends. */
  settled?: Moment
}

const moment = (look: ScreenLook): Moment => ({
  presented: look.present,
  composed: look.at,
})

/** What the key that went down at `key` did to the screen, from the trial's
 * frames in order. In a burst, `last` is when its last key went down: the
 * command part may pass through its final look on the way, so the response is
 * where it comes to rest after that key. */
export function judgeScreen(
  key: number,
  looks: ScreenLook[],
  last = key,
): ScreenTrial {
  const before = looks.filter((each) => each.at < key).at(-1)
  if (before && before.end <= SAME && before.response <= SAME)
    return { verdict: 'unchanged' }
  const after = looks.filter((each) => each.at >= key)
  const rested = after.filter((each) => each.at >= last)
  const away = rested.map((each) => each.response > SAME).lastIndexOf(true)
  const response =
    last === key
      ? rested.find((each) => each.response <= SAME)
      : rested[away + 1]
  if (!response) return { verdict: 'missing' }
  const firstChange = after.find((each) => each.start > SAME)
  let settled: ScreenLook | undefined
  for (const each of after)
    settled = each.end <= SAME ? (settled ?? each) : undefined
  return {
    verdict: 'answered',
    firstChange: firstChange && moment(firstChange),
    response: moment(response),
    settled: settled && moment(settled),
  }
}

export type Box = { x: number; y: number; w: number; h: number }

/** How far apart two gray frames of `frame` size are inside `box` (the whole
 * frame by default): the largest mean difference of any `tile` × `tile`
 * square, so a ring a few pixels wide is not lost in a large still screen. */
export function tileDistance(
  a: Uint8Array,
  b: Uint8Array,
  frame: { width: number; height: number },
  tile: number,
  box: Box = { x: 0, y: 0, w: frame.width, h: frame.height },
) {
  let largest = 0
  for (let top = box.y; top < box.y + box.h; top += tile)
    for (let left = box.x; left < box.x + box.w; left += tile) {
      let sum = 0
      let count = 0
      const bottom = Math.min(top + tile, box.y + box.h, frame.height)
      const right = Math.min(left + tile, box.x + box.w, frame.width)
      for (let row = top; row < bottom; row++)
        for (let column = left; column < right; column++) {
          const at = row * frame.width + column
          sum += Math.abs((a[at] ?? 0) - (b[at] ?? 0))
          count++
        }
      if (count > 0) largest = Math.max(largest, sum / count)
    }
  return largest
}

/** The frame-cost proxy (#4418): from the moment the UI thread starts a
 * frame (`HandleInputStart`) to the RenderThread's `FrameCompleted`, in ms,
 * from `dumpsys gfxinfo <package> framestats`. Wall time, not CPU time: it
 * includes waits for a core and for the GPU's buffer, and leaves out the JS
 * thread's work before the frame. Each valid frame once (flags 0), by its
 * intended vsync. */
export function readFrameStats(log: string) {
  const frames = new Map<number, number>()
  let columns: string[] | undefined
  for (const line of log.split('\n').map((each) => each.trim())) {
    if (line.startsWith('Flags,')) {
      columns = line.split(',')
      continue
    }
    if (!columns || !/^\d+,/.test(line)) {
      if (line === '---PROFILEDATA---') continue
      columns = undefined
      continue
    }
    const values = line.split(',').map(Number)
    const field = (name: string) => values[columns!.indexOf(name)] ?? 0
    if (field('Flags') !== 0) continue
    const vsync = field('IntendedVsync') / 1e6
    frames.set(
      vsync,
      (field('FrameCompleted') - field('HandleInputStart')) / 1e6,
    )
  }
  return [...frames]
    .sort(([a], [b]) => a - b)
    .map(([vsync, cost]) => ({ vsync, cost }))
}

/** 165 FPS average and 60 FPS 1% low as computational equivalents (#4418):
 * the mean cost against 1000/165 ms, and the mean of the ceil(N × 1%)
 * largest against 1000/60 ms, unrounded. */
export function frameBudget(costs: number[]) {
  const sorted = [...costs].sort((a, b) => b - a)
  const tail = Math.ceil(sorted.length * 0.01)
  const mean = (values: number[]) =>
    values.reduce((sum, each) => sum + each, 0) / values.length
  const average = mean(sorted)
  const tailMean = mean(sorted.slice(0, tail))
  return {
    frames: sorted.length,
    mean: average,
    tail,
    tailMean,
    meanMet: average <= 1000 / 165,
    tailMet: tailMean <= 1000 / 60,
  }
}

const KEYS = {
  up: 19,
  down: 20,
  left: 21,
  right: 22,
  select: 23,
  back: 4,
  home: 3,
  play: 85,
} as const
export type KeyName = keyof typeof KEYS

/** Where a trial looks, in the 480 × 270 gray frame the analysis reads; the
 * recorder's clock overlay, in the top 12 rows, is left out of each. */
export const FRAME = { width: 480, height: 270 }
/** The page without its last columns, where Android draws the scroll bar. It
 * comes with the page and fades by itself some 1.4 s later (#4877), which is
 * no answer to a key. */
const EDGE = 475
/** Início's own scroll bar: the page ends 28 dp before the screen's edge
 * (`pr-7`, cinema.tsx), and the bar, 4 dp wide, stands inside it at columns
 * 464 and 465. */
const HOME_BAR = { from: 463, to: 467 }
/** A box that crosses that bar, in the two parts beside it. */
const besideHomeBar = ({ x, y, w, h }: Box): Box[] => [
  { x, y, w: HOME_BAR.from - x, h },
  { x: HOME_BAR.to, y, w: x + w - HOME_BAR.to, h },
]
export const BOXES: Record<string, Box[]> = {
  screen: besideHomeBar({ x: 0, y: 14, w: EDGE, h: 256 }),
  /** The side menu, open or closed. */
  rail: [{ x: 16, y: 55, w: 128, h: 190 }],
  /** Everything right of the closed menu. */
  page: besideHomeBar({ x: 48, y: 14, w: EDGE - 48, h: 256 }),
  /** Only Back to Buscar: the results bar faded at 469–471 in #4877.
   * Leave two pixels on each side, keeping the same gap for Início's bar. */
  searchReturn: [
    { x: 48, y: 14, w: HOME_BAR.from - 48, h: 256 },
    { x: 474, y: 14, w: EDGE - 474, h: 256 },
  ],
  /** Início without the focused card, where a trailer may play. */
  home: [
    { x: 0, y: 14, w: 50, h: 256 },
    ...besideHomeBar({ x: 276, y: 14, w: EDGE - 276, h: 150 }),
    ...besideHomeBar({ x: 50, y: 160, w: EDGE - 50, h: 110 }),
  ],
  /** Buscar: the query, the letters and the results. */
  query: [{ x: 56, y: 14, w: 156, h: 26 }],
  letters: [{ x: 56, y: 44, w: 156, h: 200 }],
  results: [{ x: 218, y: 14, w: EDGE - 218, h: 256 }],
  /** A film's page, scrolled to its tabs: under where a trailer may play. */
  tabs: [{ x: 56, y: 96, w: 150, h: 28 }],
  section: [{ x: 56, y: 96, w: EDGE - 56, h: 174 }],
  /** The player: inside the play button, a solid disc while it has the focus,
   * and the time played. From the sizes in PlayerControls.kt, not yet checked
   * on the device. */
  toggle: [{ x: 52, y: 236, w: 16, h: 16 }],
  elapsed: [{ x: 26, y: 217, w: 24, h: 8 }],
}

/** Squares small enough that one thin letter is not lost in them. */
const FINE_TILE = 8
const TILE = 16
const FINE = new Set(['query', 'tabs', 'toggle', 'elapsed'])

/** Light text straight over a film, by region: the picture under it moves, so
 * only its strokes are compared. The number brings the strokes' difference to
 * the scale of SAME. Over three runs on the Fire Stick (#4444), the same time
 * over another picture differed by up to 6.9, and another time by 10.8 or
 * more. */
const TEXT_OVER_FILM: Record<string, number> = { elapsed: 2.9 }
/** Wider than a stroke, in pixels of FRAME. */
const STROKE = 4

/** A frame with only the light strokes of a box: how opaque each pixel is over
 * the picture beside it, 0 to 255. Beside it: the brightest run of STROKE
 * pixels it is part of, as bright as its darkest pixel. */
function strokes(frame: Uint8Array, box: Box) {
  const out = new Uint8Array(frame.length)
  for (let y = box.y; y < box.y + box.h; y++) {
    const pixel = (x: number) =>
      frame[
        y * FRAME.width + Math.min(box.x + box.w - 1, Math.max(box.x, x))
      ] ?? 0
    for (let x = box.x; x < box.x + box.w; x++) {
      let beside = 0
      for (let from = x - STROKE + 1; from <= x; from++) {
        let darkest = 255
        for (let at = from; at < from + STROKE; at++)
          darkest = Math.min(darkest, pixel(at))
        beside = Math.max(beside, darkest)
      }
      out[y * FRAME.width + x] =
        ((pixel(x) - beside) / Math.max(1, 255 - beside)) * 255
    }
  }
  return out
}

/** How far apart two frames are over a named region: its tiles' largest
 * mean difference. */
export function regionDistance(a: Uint8Array, b: Uint8Array, region: string) {
  const boxes = BOXES[region]
  if (!boxes) throw new Error(`no region ${region}`)
  const tile = FINE.has(region) ? FINE_TILE : TILE
  const scale = TEXT_OVER_FILM[region]
  if (scale !== undefined)
    return Math.max(
      ...boxes.map(
        (box) =>
          tileDistance(strokes(a, box), strokes(b, box), FRAME, tile, box) /
          scale,
      ),
    )
  return Math.max(...boxes.map((box) => tileDistance(a, b, FRAME, tile, box)))
}

/** How far a frame is from having answered in the region that shows the
 * command: from how it looks at the end or, for a region named with a leading
 * `!`, 0 as soon as it stops looking as it did before the key. That is for
 * controls that hide over a film, whose end is a moving picture. */
export function commandDistance(
  frame: Uint8Array,
  start: Uint8Array,
  end: Uint8Array,
  region: string,
) {
  if (!region.startsWith('!')) return regionDistance(frame, end, region)
  return regionDistance(frame, start, region.slice(1)) > SAME ? 0 : Infinity
}

/** One step of a route: keys or a shell command the trials do not measure,
 * or a measured key (`key`), a burst of quick keys 150 ms apart (`keys`), a held key (`hold`,
 * for `ms`) or a shell command such as a launch (`exec`). `response` and
 * `ready` name the boxes that show the command and the whole result;
 * `window`: from the key down to the dump, in ms. */
export type Step =
  | { setup: KeyName[]; pause?: number }
  | { shell: string; pause?: number }
  | {
      kind: string
      response?: string
      ready?: string
      window?: number
      key?: KeyName
      keys?: KeyName[]
      hold?: KeyName
      ms?: number
      exec?: string
    }

/** A remote's press lasts about this long (#4350: a median of 42 ms). */
const PRESS_MS = 45
const BURST_MS = 150
const REPEAT_AFTER_MS = 500
const REPEAT_EVERY_MS = 50
const SETUP_PAUSE_MS = 1200
const WINDOW_MS = 1500
const AFTER_DUMP_MS = 300

/** The key presser's script (tv-latency-run.ts) for a route on any screen:
 * each measured step is marked `mark trial <n> <kind> <key> <response>/<ready>`
 * and ends with the dumps of the app layer's presentations and of its frame
 * stats. `layer`: the app's layer in SurfaceFlinger; `app`: its package. */
export function screenPlan(layer: string, app: string, steps: Step[]) {
  const lines = ['clock']
  let index = 0
  const press = (key: KeyName) =>
    lines.push(`down ${KEYS[key]}`, `wait ${PRESS_MS}`, `up ${KEYS[key]}`)
  const dump = (waited: number, window: number) =>
    lines.push(
      `wait ${window - waited}`,
      `exec dumpsys SurfaceFlinger --latency "${layer}"`,
      `exec dumpsys gfxinfo ${app} framestats | grep -E "^(Flags|[0-9]+,)"`,
      `wait ${AFTER_DUMP_MS}`,
      'clock',
    )
  for (const step of steps) {
    if ('shell' in step) {
      lines.push(`mark trial ${index++} setup shell -`, `exec ${step.shell}`)
      lines.push(`wait ${step.pause ?? SETUP_PAUSE_MS}`)
      continue
    }
    if ('setup' in step) {
      lines.push(`mark trial ${index++} setup ${step.setup.join(',')} -`)
      for (const key of step.setup) {
        press(key)
        lines.push(`wait ${step.pause ?? SETUP_PAUSE_MS}`)
      }
      continue
    }
    const boxes = `${step.response ?? 'screen'}/${step.ready ?? 'screen'}`
    const window = step.window ?? WINDOW_MS
    const mark = (key: string) =>
      lines.push(`mark trial ${index++} ${step.kind} ${key} ${boxes}`)
    if (step.exec) {
      mark('exec')
      lines.push(`exec ${step.exec}`)
      dump(0, window)
    } else if (step.keys) {
      step.keys.forEach((key, at) => {
        if (at > 0) lines.push(`wait ${BURST_MS - PRESS_MS}`)
        mark(key)
        press(key)
      })
      dump(PRESS_MS, window)
    } else if (step.hold) {
      const key = step.hold
      mark(key)
      lines.push(`down ${KEYS[key]}`, `wait ${REPEAT_AFTER_MS}`)
      for (let repeat = 1; ; repeat++) {
        lines.push(`repeat ${KEYS[key]} ${repeat}`)
        if (REPEAT_AFTER_MS + repeat * REPEAT_EVERY_MS > (step.ms ?? 1000))
          break
        lines.push(`wait ${REPEAT_EVERY_MS}`)
      }
      lines.push(`up ${KEYS[key]}`)
      dump(0, window)
    } else if (step.key) {
      mark(step.key)
      press(step.key)
      dump(PRESS_MS, window)
    }
  }
  return lines.join('\n') + '\n'
}
