// Any phone screen, not only the launch (#4425 knows only that): what a route
// of phone-routes.ts touches, and how each trial is judged (#4418). It is the
// phone's side of tv-screen.ts, whose judge and distances it uses; the device
// side is phone-latency-run.ts.

import {
  frontGuard,
  playGuard,
  profileGuard,
  readings,
  wordsGuard,
} from './phone-latency.ts'
import {
  judgeScreen,
  tileDistance,
  type Box,
  type ScreenLook,
} from './tv-screen.ts'
import { SAME, type Moment } from './tv-latency.ts'

export type Point = { x: number; y: number }

/** What to aim at, found on the screen by a rehearsal of the route, so a
 * route names no title and no position: words it shows or says, the start of
 * its id, or a thing to tap at least `tall` px tall. `nth`: which of them, in
 * the order of the screen. */
export type Find = { nth?: number; under?: number } & (
  | { words: string }
  | { id: string }
  | { tall: number }
)

/** The phone's 1080 x 2400, and where its tab bar starts. */
const WIDTH = 1080
export const TABS_TOP = 2161

const plain = (text: string) =>
  text
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&')

/** The middle of what shows of a target, in a `uiautomator dump`; none when
 * it is not in sight. `under`: only below this y. */
export function findOnScreen(dump: string, find: Find): Point | undefined {
  const found = [...dump.matchAll(/<node [^>]*>/g)].flatMap(([node]) => {
    const field = (name: string) =>
      plain(new RegExp(` ${name}="([^"]*)"`).exec(node)?.[1] ?? '')
    const [left, top, right, bottom] = (
      field('bounds').match(/-?\d+/g) ?? []
    ).map(Number)
    if (bottom === undefined) return []
    const box = { left: left!, top: top!, right: right!, bottom }
    const wanted =
      'words' in find
        ? field('text') === find.words || field('content-desc') === find.words
        : 'id' in find
          ? field('resource-id').startsWith(find.id)
          : field('clickable') === 'true' && box.bottom - box.top >= find.tall
    if (!wanted || box.top < (find.under ?? 0)) return []
    // The page scrolls under the tab bar; the tabs themselves start in it.
    const foot = box.top >= TABS_TOP && 'words' in find ? Infinity : TABS_TOP
    const shown = {
      left: Math.max(box.left, 0),
      right: Math.min(box.right, WIDTH),
      top: Math.max(box.top, 0),
      bottom: Math.min(box.bottom, foot),
    }
    if (shown.right <= shown.left || shown.bottom <= shown.top) return []
    return [
      {
        x: Math.round((shown.left + shown.right) / 2),
        y: Math.round((shown.top + shown.bottom) / 2),
      },
    ]
  })
  return found[find.nth ?? 0]
}

/** One thing a finger does: a tap, a finger moved `by` px in `ms`, thrown or,
 * with `rest`, held still before it lifts; or a key, such as Back (4) or a
 * letter typed. */
export type Act =
  | { tap: Find | Point }
  | {
      drag: Find | Point
      by: readonly [number, number]
      ms: number
      rest?: boolean
    }
  | { key: number }

/** One step of a route: acts or a shell command no trial measures, or a
 * measured trial of one `kind`, whose acts, when more than one, come `every`
 * ms. `response` and `ready` name the regions that show the command and the
 * whole result. `answer`: the response is the region as it `end`s, or, where
 * the picture goes on moving, its first `change`. */
export type PhoneStep =
  | { do: Act[]; pause?: number }
  | { shell: string; pause?: number }
  /** Goes on only with the named profile's tab bar on the screen, or with
   * these words where the rehearsal found them, or with a play button there
   * of a film nobody is in the middle of. */
  | { guard: 'profile' | { words: string } | { play: Point }; pause?: number }
  | {
      kind: string
      do: Act[]
      every?: number
      response?: Region
      ready?: Region
      answer?: 'end' | 'change'
      window?: number
    }

/** The recording's square (`RECORDING` in phone-latency.ts) as the analysis
 * reads it: a quarter of the phone's pixels, and the screen in the middle. */
export const SQUARE = 600
const SCALE = 4
const BAND = 165
/** A page's width without its scroll bar, which appears with the page and
 * fades by itself about 2 s later. */
const BODY = 1052
/** Each region, in the phone's pixels: upright, below the status bar, whose
 * clock changes on its own, or for the player on its side. */
const REGIONS = {
  app: { x: 0, y: 80, w: BODY, h: 2250 },
  page: { x: 0, y: 80, w: BODY, h: 2080 },
  tabs: { x: 0, y: 2160, w: 1080, h: 170 },
  /** The top of a page: its way back, its name or its search field. */
  top: { x: 0, y: 80, w: BODY, h: 260 },
  /** Explorar's search field. */
  field: { x: 44, y: 124, w: 632, h: 124 },
  /** The replacement page, below Explore's controls down to the tabs. */
  grid: { x: 0, y: 400, w: BODY, h: 1760 },
  /** What the keyboard leaves in sight under the search field. */
  results: { x: 0, y: 340, w: BODY, h: 1060 },
  /** What an open sheet or the middle of a page shows. */
  middle: { x: 0, y: 600, w: BODY, h: 1200 },
  player: { x: 0, y: 0, w: 2400, h: 1080, side: true },
  'player-play': { x: 1040, y: 380, w: 320, h: 320, side: true },
  'player-bar': { x: 200, y: 780, w: 2000, h: 280, side: true },
} as const
/** Where a trial looks. */
export type Region = keyof typeof REGIONS

/** A region's box in the recorded square. */
export function regionBoxes(name: string): Box[] {
  if (!(name in REGIONS)) throw new Error(`no region ${name}`)
  const region = REGIONS[name as Region]
  const side = 'side' in region
  return [
    {
      x: Math.round(region.x / SCALE) + (side ? 0 : BAND),
      y: Math.round(region.y / SCALE) + (side ? BAND : 0),
      w: Math.round(region.w / SCALE),
      h: Math.round(region.h / SCALE),
    },
  ]
}

/** Tiles of about a tab's icon, as on the launch (#4425). */
const TILE = 16

/** How far apart two recorded frames are in a region, outside `caret`. */
export const squareDistance = (
  a: Uint8Array,
  b: Uint8Array,
  region: string,
  caret?: Box,
) => {
  let other = b
  if (caret) {
    other = b.slice()
    for (let y = caret.y; y < caret.y + caret.h; y++) {
      const from = y * SQUARE + caret.x
      other.set(a.subarray(from, from + caret.w), from)
    }
  }
  return Math.max(
    ...regionBoxes(region).map((box) =>
      tileDistance(a, other, { width: SQUARE, height: SQUARE }, TILE, box),
    ),
  )
}

/** A caret is 2 dp wide, and the recorder's scaling smears it. */
const CARET = { w: 4, h: 24 }

/** Where a caret blinks: all that sets two frames of a region apart, when that
 * is a thin upright bar. Half a second apart, it is not an answer. */
export function caretBox(
  a: Uint8Array,
  b: Uint8Array,
  region: string,
): Box | undefined {
  const xs: number[] = []
  const ys: number[] = []
  for (const box of regionBoxes(region))
    for (let y = box.y; y < box.y + box.h; y++)
      for (let x = box.x; x < box.x + box.w; x++)
        if (Math.abs(a[y * SQUARE + x]! - b[y * SQUARE + x]!) > SAME * 2) {
          xs.push(x)
          ys.push(y)
        }
  if (!xs.length) return undefined
  const [x, y] = [Math.min(...xs), Math.min(...ys)]
  const [w, h] = [Math.max(...xs) - x + 1, Math.max(...ys) - y + 1]
  return w <= CARET.w && h <= CARET.h && h > w ? { x, y, w, h } : undefined
}

/** One recorded frame, as tv-screen.ts reads it, and how far the region of
 * the command is from how it `was` before the input. */
export type PhoneLook = ScreenLook & { was: number }

/** What the inputs at `downs` did, in ms: the first change from the first
 * input; the response and the screen at rest from the last. */
export function judgePhone(
  downs: number[],
  answer: 'end' | 'change',
  looks: PhoneLook[],
) {
  const first = downs[0] ?? 0
  const last = downs.at(-1) ?? first
  const since = (moment: Moment | undefined, from: number) =>
    moment && (moment.presented ?? moment.composed) - from
  const judged = judgeScreen(first, looks, last)
  const settled = since(judged.settled, last)
  if (answer === 'change') {
    const change = looks.find((each) => each.at >= first && each.was > SAME)
    if (!change) return { verdict: 'unchanged' as const }
    const at = (change.present ?? change.at) - first
    return {
      verdict: 'answered' as const,
      firstChange: at,
      response: at,
      settled,
    }
  }
  if (judged.verdict !== 'answered') return { verdict: judged.verdict }
  return {
    verdict: judged.verdict,
    firstChange: since(judged.firstChange, first),
    response: since(judged.response, last),
    settled,
  }
}

const PRESS_MS = 50
const MOVE_MS = 8
/** Longer than the 100 ms Android reads a finger's speed from. */
const REST_MS = 160
const SETUP_PAUSE_MS = 1200
const WINDOW_MS = 1500
const AFTER_READS_MS = 300
/** At 120 Hz SurfaceFlinger keeps about a second of frames. */
const READ_EVERY_MS = 900
/** What one of the toucher's `exec`s takes on the Redmi, about. */
const EXEC_MS = 100
/** What reading the screen once takes there, about. */
const GUARD_MS = 3000
/** What follows a trial's window until the next step: three readings, a look
 * at the window in front and a wait. */
const AFTER_WINDOW_MS = 4 * EXEC_MS + AFTER_READS_MS
/** The window of a trial whose next step comes `apart` ms after its input. */
export const windowFor = (apart: number) => apart - AFTER_WINDOW_MS

export const isPoint = (target: Find | Point): target is Point => 'x' in target

/** The toucher's script (phone-latency-run.ts) for a route. `points`: where
 * the rehearsal found each `Find` of the route, in order. */
export function phoneScreenPlan(
  steps: PhoneStep[],
  points: Point[],
  app: string,
  activity?: string,
  profile?: string,
) {
  const { reads } = readings(app, activity)
  const lines = ['clock']
  let next = 0
  const at = (target: Find | Point) => {
    const point = isPoint(target) ? target : points[next++]
    if (!point) throw new Error('rehearse the route: a target has no place')
    return point
  }
  /** Writes one act; how long it took, in ms. */
  const act = (each: Act) => {
    if ('key' in each) {
      lines.push(`key ${each.key}`)
      return 0
    }
    if ('tap' in each) {
      const { x, y } = at(each.tap)
      lines.push(`down ${x} ${y}`, `wait ${PRESS_MS}`, `up ${x} ${y}`)
      return PRESS_MS
    }
    const { x, y } = at(each.drag)
    const [dx, dy] = each.by
    const count = Math.max(1, Math.round(each.ms / MOVE_MS))
    const end = `${x + dx} ${y + dy}`
    lines.push(`down ${x} ${y}`)
    for (let move = 1; move <= count; move++)
      lines.push(
        `wait ${MOVE_MS}`,
        `move ${Math.round(x + (dx * move) / count)} ${Math.round(y + (dy * move) / count)}`,
      )
    // A held finger goes on reporting its place, as a real one does.
    for (let held = 0; each.rest && held < REST_MS; held += MOVE_MS)
      lines.push(`wait ${MOVE_MS}`, `move ${end}`)
    lines.push(`up ${end}`)
    return count * MOVE_MS + (each.rest ? REST_MS : 0)
  }
  steps.forEach((step, index) => {
    if (!('kind' in step)) {
      lines.push(`mark trial ${index} setup - -`)
      if ('shell' in step) lines.push(`exec ${step.shell}`)
      if ('guard' in step) {
        const { guard } = step
        const { command } =
          guard === 'profile'
            ? profileGuard(app, profile)
            : 'play' in guard
              ? playGuard(app, guard.play)
              : wordsGuard(app, guard.words, at(guard))
        lines.push(`guard ${command}`)
        if (!lines.includes(`front ${app}`)) lines.push(`front ${app}`)
      }
      for (const each of 'do' in step ? step.do : []) {
        act(each)
        lines.push(`wait ${step.pause ?? SETUP_PAUSE_MS}`)
      }
      if ('do' in step) lines.push(frontGuard(app))
      else lines.push(`wait ${step.pause ?? SETUP_PAUSE_MS}`)
      return
    }
    const name = Object.keys(step.do[0] ?? {})[0] ?? '-'
    lines.push(
      `mark trial ${index} ${step.kind} ${name} ${step.response ?? 'app'}/${step.ready ?? 'app'}/${step.answer ?? 'end'}`,
    )
    step.do.forEach((each, order) => {
      const took = act(each)
      const last = order === step.do.length - 1
      const window = step.window ?? WINDOW_MS
      // A trial's window counts from a tap's touch, and from where a finger
      // that moved lifts.
      const thrown = 'drag' in each && !each.rest
      let left = last
        ? window - ('drag' in each ? 0 : took)
        : Math.max(0, (step.every ?? 0) - took)
      for (; last && thrown && left > READ_EVERY_MS; left -= READ_EVERY_MS)
        lines.push(`wait ${READ_EVERY_MS}`, ...reads)
      lines.push(`wait ${left}`)
    })
    lines.push(...reads, frontGuard(app), `wait ${AFTER_READS_MS}`, 'clock')
  })
  return lines.join('\n') + '\n'
}

/** About how long a script runs, in seconds: the recorder stops at 180. */
export const planSeconds = (script: string) =>
  script.split('\n').reduce((sum, line) => {
    if (line.startsWith('wait ')) return sum + Number(line.slice(5))
    if (line.startsWith('guard '))
      return sum + (line.includes('uiautomator') ? GUARD_MS : EXEC_MS)
    return line.startsWith('exec ') ? sum + EXEC_MS : sum
  }, 0) / 1000

// Only for lists-more. Keep the dump and the title/year keys in memory.
// A unique target must own its centre, including against overlapping controls.
export function listScreen(dump: string, app: string) {
  const nodes = [...dump.matchAll(/<node [^>]*>/g)].flatMap(([node]) => {
    const field = (name: string) =>
      plain(new RegExp(` ${name}="([^"]*)"`).exec(node)?.[1] ?? '')
    const [l, t, r, b] = (field('bounds').match(/-?\d+/g) ?? []).map(Number)
    if (
      l === undefined ||
      t === undefined ||
      r === undefined ||
      b === undefined ||
      l >= r ||
      t >= b ||
      field('package') !== app
    )
      return []
    return [
      {
        l,
        t,
        r,
        b,
        id: field('resource-id'),
        label: field('content-desc') || field('text'),
        active: field('enabled') === 'true',
        clickable: field('clickable') === 'true',
        selected: field('selected') === 'true',
      },
    ]
  })
  type Node = (typeof nodes)[number]
  const one = (id: string) => {
    const matches = nodes.filter((n) => n.id === id)
    if (matches.length > 1) throw new Error('ambiguous list control')
    return matches[0]
  }
  const centre = (node: Node) => {
    const { l, t, r, b } = node
    const x = Math.round((l + r) / 2)
    const y = Math.round((t + b) / 2)
    if (
      !node.active ||
      !node.clickable ||
      l < 0 ||
      r > WIDTH ||
      t < 80 ||
      b > (node.id === 'menu/explore' ? 2400 : TABS_TOP) ||
      nodes.some(
        (n) =>
          n !== node &&
          n.clickable &&
          n.l <= x &&
          n.r >= x &&
          n.t <= y &&
          n.b >= y,
      )
    )
      throw new Error('unsafe list target')
    return { x, y }
  }
  return {
    explore() {
      const tab = one('menu/explore')
      if (!tab || tab.label !== 'Explorar' || tab.t < TABS_TOP)
        throw new Error('missing Explore tab')
      return centre(tab)
    },
    title() {
      if (!one('title-header') || one('grid/more'))
        throw new Error('title did not open')
    },
    grid() {
      if (!one('menu/explore')?.selected || one('title-header'))
        throw new Error('outside Explore')
      const cards = nodes.flatMap((n) => {
        // cardLabel starts with the title and year. Ignore changing metadata.
        const key = /^.+? \(\d{4}\)(?=,|$)/.exec(n.label)?.[0]
        if (
          !key ||
          !n.clickable ||
          n.t < 340 ||
          n.b > TABS_TOP ||
          n.b - n.t < 300 ||
          n.r - n.l > WIDTH / 2 ||
          n.label.endsWith('no TMDB')
        )
          return []
        return [{ key, point: centre(n) }]
      })
      if (
        cards.length < 2 ||
        new Set(cards.map((c) => c.key)).size !== cards.length
      )
        throw new Error('missing or ambiguous list cards')
      const more = one('grid/more')
      if (!more || more.b > TABS_TOP || more.b - more.t < 60) return undefined
      if (
        more.label !== 'Mais resultados' ||
        cards.some((c) => c.point.y >= more.t)
      )
        throw new Error('unexpected list footer')
      return { cards, more: centre(more) }
    },
  }
}
