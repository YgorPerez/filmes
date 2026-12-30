// How long an arrow on the Fire Stick takes to put the ring on the intended
// title at the fixed spot of the TV's Início (#4407). The device side, which
// presses the keys, records the screen and reads the app layer's
// presentation, is tv-latency-run.ts. This file holds what can be proved
// without a device: reading the recording's clock, telling one frame from
// another, matching frames to presentations and summing up.

/** What a set of measurements comes to, in milliseconds. A response that
 * never came counts as slower than any other: a percentile that lands on it
 * is `undefined`. */
export type Summary = {
  samples: number
  failures: number
  p50: number | undefined
  p95: number | undefined
  max: number | undefined
  /** The share of all samples, failures included, at or under 100 ms. */
  within100: number
}

/** Nearest rank: the smallest value with at least `share` of the samples at
 * or under it. */
function rank(sorted: number[], share: number) {
  const value = sorted[Math.ceil(share * sorted.length) - 1]
  return value === undefined || value === Infinity ? undefined : value
}

export function summarize(samples: (number | undefined)[]): Summary {
  const sorted = samples
    .map((sample) => sample ?? Infinity)
    .sort((a, b) => a - b)
  return {
    samples: sorted.length,
    failures: sorted.filter((sample) => sample === Infinity).length,
    p50: rank(sorted, 0.5),
    p95: rank(sorted, 0.95),
    max: rank(sorted, 1),
    within100:
      sorted.length === 0
        ? 0
        : sorted.filter((sample) => sample <= 100).length / sorted.length,
  }
}

/** How far the recorder's composition of a frame may come after the app
 * layer's presentation of it, and before it, in ms. Measured on the AFTSS at
 * 59.94 Hz: 3.5 ms after and 13.6 ms before, plus a margin under a cycle. */
const COMPOSED_AFTER_MS = 5
const COMPOSED_BEFORE_MS = 17

/** The app layer's presentation each recorded frame shows, in order: both
 * lists on the device's monotonic clock, in ms. SurfaceFlinger composes the
 * recorder's virtual display in the same pass as the screen, so each frame
 * that came from the app has one presentation, never shared. */
export function matchPresents(frames: number[], presents: number[]) {
  const sorted = [...presents].sort((a, b) => a - b)
  let next = 0
  return frames.map((frame) => {
    while (next < sorted.length && sorted[next]! < frame - COMPOSED_AFTER_MS)
      next++
    const present = sorted[next]
    if (present === undefined || present > frame + COMPOSED_BEFORE_MS)
      return undefined
    next++
    return present
  })
}

export type Key = {
  action: 'down' | 'up'
  code: number
  repeat: number
  /** Monotonic, in ms. */
  at: number
}

/** What the key presser wrote on the device: every time in ms on the
 * monotonic clock, which SurfaceFlinger also uses. */
export type Run = {
  /** The wall clock and the monotonic one read together, to place the
   * recorder's overlay, which is on the wall clock. */
  clocks: Clock[]
  marks: { name: string; at: number }[]
  keys: Key[]
  /** The app layer's actual presentations, each once. */
  presents: number[]
  /** The display's refresh period in ms, from SurfaceFlinger. */
  period: number | undefined
}

const ms = (nanoseconds: string) => Number(nanoseconds) / 1e6
/** What SurfaceFlinger writes for a frame not yet on the screen. */
const PENDING = '9223372036854775807'

export function readRun(log: string): Run {
  const run: Run = {
    clocks: [],
    marks: [],
    keys: [],
    presents: [],
    period: undefined,
  }
  const presents = new Set<number>()
  let dumping = false
  let periodNext = false
  for (const line of log.split('\n').map((each) => each.trim())) {
    const words = line.split(' ')
    if (words[0] === 'exec-begin') {
      dumping = true
      periodNext = true
    } else if (words[0] === 'exec-end') dumping = false
    else if (words[0] === 'clock')
      run.clocks.push({
        realtime: Number(words[1]),
        monotonic: ms(words[2] ?? ''),
        zone: Number(words[3] ?? 0),
      })
    else if (words[0] === 'mark')
      run.marks.push({
        name: words.slice(1, -1).join(' '),
        at: ms(words.at(-1) ?? ''),
      })
    else if (words[0] === 'key')
      run.keys.push({
        action: words[1] === 'down' ? 'down' : 'up',
        code: Number(words[2]),
        repeat: Number(words[3]),
        at: ms(words[4] ?? ''),
      })
    else if (dumping && periodNext && /^\d+$/.test(line)) {
      run.period = ms(line)
      periodNext = false
    } else if (dumping) {
      // The other dumps have tabs of their own.
      const actual = /^\d+\t(\d+)\t\d+$/.exec(line)?.[1]
      if (actual && actual !== '0' && actual !== PENDING)
        presents.add(ms(actual))
    }
  }
  run.presents = [...presents].sort((a, b) => a - b)
  return run
}

/** The recorder's overlay (`screenrecord --bugreport`, Android 9) at 960x540:
 * the frame's time on the wall clock as `HH:MM:SS.mmm`, white on black, in
 * the top 24 rows. Its digits are as wide as one another, so each sits in a
 * cell of its own: where each starts, in the strip's 200 columns. */
export const OVERLAY = { width: 200, height: 24 }
const DIGIT_CELLS = [2, 13, 30, 41, 58, 69, 86, 97, 108]
const DIGIT_TOP = 8
/** Each digit as the overlay draws it: `#` bright, `+` half, `.` dark. */
const DIGITS = [
  '..+####+...|.#######+..|+##+..###..|###...+##+.|###...+##+.|###...+##+.|###....##+.|###...+##+.|###...+##+.|###...+##+.|+##...+##+.|.###++###..|.+######+..|..+####....|...........',
  '...+##.....|+#####.....|+#####.....|...###.....|...+##.....|...+##.....|...+##.....|...+##.....|...+##.....|...+##.....|...+##.....|...+##.....|...+##.....|...+##.....|...........',
  '.+#####+...|.#######+..|###+.+###..|###...###..|++....###..|.....+###..|.....###...|....###+...|...###+....|..+##+.....|.+##+......|+###+++++..|#########+.|#########+.|...........',
  '.+#####+...|+#######+..|###..+###..|+++...###..|......###..|.....+##+..|..+####+...|...#####+..|......###..|......###..|##+...###..|###+++###..|+#######+..|.+#####....|...........',
  '.....+##+..|.....###+..|....####+..|...+####+..|...##+##+..|..+#++##+..|..##..##+..|.##+..##+..|+##+++###+.|##########.|+#########.|.....+##+..|......##+..|......##+..|...........',
  '.+#######+.|.+#######+.|.+##+++++..|.+##.......|.+##.......|.+######+..|.########+.|.+##..+###.|.......###.|.......###.|.###...###.|.###+++##+.|.+#######..|...#####...|...........',
  '...+#####..|..+######..|..###+..+..|.+##.......|.###..++...|.########..|.#########.|.###...###+|.###...+##+|.###...+##+|.+##...+##+|..###++###.|..+######+.|...+####+..|...........',
  '##########.|##########.|......+##+.|......###..|.....+##...|.....##+...|....+##....|....###....|....##+....|...+##.....|...###.....|...###.....|...###.....|...##+.....|...........',
  '...#####+..|..#######+.|.+##+.+###.|.+##...###.|.+##...###.|..###++##+.|..+######..|..#######+.|.+##...###.|.###...+##+|.###...+##+|.###+++###.|..#######+.|...#####+..|...........',
  '...#####...|..#######..|.+##+.+###.|.###...###.|.###...+##+|.###...+##+|.###...###+|.+########+|..########+|...+++.###.|.......###.|...+.+###+.|..#######..|..+####+...|...........',
].map((digit) => digit.split('|'))
/** Past this many points of difference, the cell holds no digit. */
const DIGIT_MISS = 45

const level = (value: number) => (value > 170 ? 2 : value > 90 ? 1 : 0)
const LEVEL = { '#': 2, '+': 1, '.': 0 } as Record<string, number>

function distance(strip: Uint8Array, left: number, digit: string[]) {
  let sum = 0
  digit.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const column = left + x
      const value =
        column < 0 || column >= OVERLAY.width
          ? 0
          : level(strip[(DIGIT_TOP + y) * OVERLAY.width + column] ?? 0)
      sum += Math.abs(value - (LEVEL[row[x] ?? '.'] ?? 0))
    }
  })
  return sum
}

function readDigit(strip: Uint8Array, left: number) {
  let best = { digit: -1, distance: Infinity }
  DIGITS.forEach((digit, value) => {
    for (let shift = -2; shift <= 2; shift++) {
      const apart = distance(strip, left + shift, digit)
      if (apart < best.distance) best = { digit: value, distance: apart }
    }
  })
  return best.distance <= DIGIT_MISS ? String(best.digit) : undefined
}

/** The time in the overlay of one frame's top strip, `OVERLAY` in size and
 * one byte of gray a pixel; none when a digit cannot be read. */
export function readOverlay(strip: Uint8Array) {
  const digits = DIGIT_CELLS.map((left) => readDigit(strip, left))
  if (digits.some((digit) => digit === undefined)) return undefined
  const [h1, h2, m1, m2, s1, s2, ms1, ms2, ms3] = digits
  return `${h1}${h2}:${m1}${m2}:${s1}${s2}.${ms1}${ms2}${ms3}`
}

const DAY_MS = 86_400_000

/** The wall clock and the monotonic one read together on the device, and its
 * time zone's offset from UTC, all in ms. */
export type Clock = { realtime: number; monotonic: number; zone: number }

/** A recorded frame: its time in the video, in seconds, and its overlay. */
export type Recorded = { pts: number; overlay?: string }

/** Where each frame falls on the device's monotonic clock, in ms. The video's
 * own times keep the spacing; the overlays, on the wall clock to the ms, give
 * where the video starts, by the median of their offsets. `spread`: how far
 * the farthest overlay is from that, in ms. */
export function frameTimes(frames: Recorded[], clock: Clock) {
  const day = Math.floor((clock.realtime + clock.zone) / DAY_MS) * DAY_MS
  const offsets = frames.flatMap(({ pts, overlay }) => {
    const parts = overlay?.match(/^(\d\d):(\d\d):(\d\d)\.(\d{3})$/)
    if (!parts) return []
    const [, hours, minutes, seconds, millis] = parts.map(Number)
    let wall =
      day -
      clock.zone +
      ((hours! * 60 + minutes!) * 60 + seconds!) * 1000 +
      millis!
    if (wall - clock.realtime > DAY_MS / 2) wall -= DAY_MS
    if (clock.realtime - wall > DAY_MS / 2) wall += DAY_MS
    return [wall - clock.realtime + clock.monotonic - pts * 1000]
  })
  if (offsets.length === 0) return undefined
  const sorted = [...offsets].sort((a, b) => a - b)
  const offset = sorted[Math.floor((sorted.length - 1) / 2)]!
  return {
    times: frames.map(({ pts }) => pts * 1000 + offset),
    read: offsets.length,
    spread: Math.max(...offsets.map((each) => Math.abs(each - offset))),
  }
}

/** One recorded frame of a trial: when the recorder composed it, the app
 * presentation matched to it (both monotonic, in ms) and how far, in mean
 * gray levels, three parts of the fixed spot are from the trial's settled
 * frames: the ring's place from the end's, the words under the card and the
 * picture in it from the start's and the end's. */
export type Look = {
  at: number
  present?: number | undefined
  ring: number
  words: { start: number; end: number }
  picture: { start: number; end: number }
}

/** Under this mean difference two regions show the same thing: the
 * recorder's compression stays well below it between still frames. */
export const SAME = 3

export type Moment = { presented: number | undefined; composed: number }

export type Trial = {
  /** `missing`: no frame put the ring on the new title. `unclassifiable`: the
   * settled frames before and after the key look the same. */
  verdict: 'answered' | 'missing' | 'unclassifiable'
  /** The first frame with the ring at the fixed spot over the new title's
   * words: what OK would open. */
  focus?: Moment
  /** The first frame of that with the new picture in place too. */
  picture?: Moment
  /** The first frame of any change after the key. */
  firstChange?: Moment
  /** The ring left the fixed spot before the new title came into it. */
  ringAwayFirst?: boolean
  /** The new title came over the previous picture. */
  stalePicture?: boolean
}

const moment = (look: Look): Moment => ({
  presented: look.present,
  composed: look.at,
})

/** When the key that went down at `key` put the ring on its title at the
 * fixed spot, from the trial's frames in order. */
export function judgeTrial(key: number, looks: Look[]): Trial {
  const start = looks.filter((each) => each.at < key).at(-1)
  if (
    start &&
    start.words.end <= SAME &&
    start.picture.end <= SAME &&
    start.ring <= SAME
  )
    return { verdict: 'unclassifiable' }
  const after = looks.filter((each) => each.at >= key)
  const newWords = (each: Look) =>
    each.ring <= SAME &&
    each.words.end <= SAME &&
    each.words.end < each.words.start
  const focused = after.findIndex(newWords)
  const focus = after[focused]
  if (!focus) return { verdict: 'missing' }
  const ready = after
    .slice(focused)
    .find((each) => newWords(each) && each.picture.end <= SAME)
  return {
    verdict: 'answered',
    focus: moment(focus),
    picture: ready && moment(ready),
    firstChange: after[0] && moment(after[0]),
    ringAwayFirst: after.slice(0, focused).some((each) => each.ring > SAME),
    stalePicture: focus.picture.end > SAME,
  }
}

/** The part of a 960x540 frame the trials look at: the fixed spot's card,
 * from x = 106 to 544 and y = 57 to 308 on every row of Início, and the words
 * under it. One byte of gray a pixel. */
export const CARD = { left: 100, top: 50, width: 450, height: 294 }

type Box = { x: number; y: number; w: number; h: number }
/** In the crop: thin bands over the card's four edges, where only the ring
 * is drawn; inside the card; the words under it. */
const RING: Box[] = [
  { x: 4, y: 30, w: 4, h: 205 },
  { x: 442, y: 30, w: 4, h: 205 },
  { x: 30, y: 5, w: 390, h: 4 },
  { x: 30, y: 256, w: 390, h: 4 },
]
const PICTURE: Box[] = [{ x: 14, y: 15, w: 422, h: 230 }]
/** The words in tiles about two glyphs wide: one changed digit is a large
 * part of its tile, and next to nothing of the whole line. */
const WORDS: Box[] = Array.from({ length: 18 }, (_, tile) => ({
  x: 6 + tile * 24,
  y: 264,
  w: 24,
  h: 28,
}))

function mean(a: Uint8Array, b: Uint8Array, boxes: Box[]) {
  let sum = 0
  let count = 0
  for (const { x, y, w, h } of boxes)
    for (let row = y; row < y + h; row++)
      for (let column = x; column < x + w; column++) {
        const at = row * CARD.width + column
        sum += Math.abs((a[at] ?? 0) - (b[at] ?? 0))
        count++
      }
  return sum / count
}

/** How far apart two crops of `CARD` are in each part, in mean gray levels. */
export function regionDistances(a: Uint8Array, b: Uint8Array) {
  return {
    ring: mean(a, b, RING),
    words: Math.max(...WORDS.map((tile) => mean(a, b, [tile]))),
    picture: mean(a, b, PICTURE),
  }
}

/** The row on every shelf of Início in a 960x540 frame: the fixed spot, and the
 * poster at the right of the open card (#5023). */
export const ROW = { left: 100, top: 63, width: 630, height: 240 }
/** From the poster in the spot to the one beside the open card. */
const BESIDE = 445
const POSTER = { x: 15, y: 7, w: 150, h: 225 }
/** The ring of a closed card in the spot, left and right. */
const NARROW = [5, 174]

/** The closed poster beside the open card, which Right brings to the spot. */
export function posterBeside(row: Uint8Array) {
  const { x, y, w, h } = POSTER
  const poster = new Uint8Array(w * h)
  for (let line = 0; line < h; line++) {
    const from = (y + line) * ROW.width + x + BESIDE
    poster.set(row.subarray(from, from + w), line * w)
  }
  return poster
}

/** Whether that poster stands closed in the fixed spot, in the ring. */
export function ringedInSpot(row: Uint8Array, poster: Uint8Array) {
  const { x, y, w, h } = POSTER
  for (const edge of NARROW) {
    let light = 0
    for (let line = y; line < y + h; line++)
      for (let column = edge; column < edge + 3; column++)
        light += row[line * ROW.width + column] ?? 0
    if (light / (h * 3) < 170) return false
  }
  let apart = 0
  for (let line = 0; line < h; line++)
    for (let column = 0; column < w; column++)
      apart += Math.abs(
        (row[(y + line) * ROW.width + x + column] ?? 0) -
          (poster[line * w + column] ?? 0),
      )
  return apart / (w * h) <= 2 * SAME
}

const KEYS = {
  up: 19,
  down: 20,
  left: 21,
  right: 22,
  select: 23,
  back: 4,
} as const
type KeyName = keyof typeof KEYS

/** A remote's press lasts about this long (#4350: a median of 42 ms). */
const PRESS_MS = 45
/** From one key down to the next in a burst of quick taps. */
const BURST_MS = 150
/** Android's key repeat: the first after 500 ms, then every 50 ms. */
const REPEAT_AFTER_MS = 500
const REPEAT_EVERY_MS = 50
/** From a trial's key down to the dump of the app layer, when the trial's
 * frames are over and fewer than SurfaceFlinger's 127 are kept. */
const TRIAL_MS = 1500
const AFTER_DUMP_MS = 300

/** The key presser's script for one launch of the app, from the profile
 * picker with the profile focused: what each trial presses, marked with its
 * kind, key and, on the second row, the poster it aims at (`p1` the first).
 * `layer`: the app's layer in SurfaceFlinger; `shelf`: how many shelves down
 * the taps go, and `far` how many titles along it (#4408). */
export function launchPlan(
  layer: string,
  { shelf = 1, far = 8 } = {},
  timingApp?: string,
) {
  const lines = ['clock']
  let index = 0
  let poster = 0
  const mark = (kind: string, key: KeyName) => {
    if (poster > 0 && (key === 'left' || key === 'right'))
      poster += key === 'right' ? 1 : -1
    const target = poster > 0 && kind !== 'hold' ? `p${poster}` : '-'
    lines.push(`mark trial ${index++} ${kind} ${key} ${target}`)
  }
  const press = (key: KeyName) =>
    lines.push(`down ${KEYS[key]}`, `wait ${PRESS_MS}`, `up ${KEYS[key]}`)
  const dump = (waited: number) =>
    lines.push(
      `wait ${TRIAL_MS - waited}`,
      `exec dumpsys SurfaceFlinger --latency "${layer}"`,
      ...(timingApp
        ? [
            `exec dumpsys gfxinfo ${timingApp} framestats | grep -E '^(Flags,|[0-9]+,[0-9]+,)'`,
            "exec logcat -d -v raw -s RingTiming:I '*:S' | grep -E '^(key|focus|draw) [0-9]+ [0-9]+ [0-9]+$' | tail -n 24 | sed 's/^/ring /'",
          ]
        : []),
      `wait ${AFTER_DUMP_MS}`,
      'clock',
    )
  const tap = (kind: string, key: KeyName) => {
    mark(kind, key)
    press(key)
    dump(PRESS_MS)
  }
  mark('startup', 'select')
  press('select')
  dump(PRESS_MS - 6500)
  tap('first', 'right')
  tap('tap', 'left')
  if (shelf > 1) {
    mark('way', 'down')
    for (let passed = 1; passed < shelf; passed++) {
      press('down')
      lines.push(`wait ${TRIAL_MS}`)
    }
    dump(0)
  }
  tap('vertical', 'down')
  poster = 1
  for (const key of ['right', 'left'] as const)
    for (let step = 0; step < far; step++) tap('tap', key)
  for (const key of ['right', 'right', 'left', 'left'] as const) {
    for (let step = 0; step < 3; step++) {
      if (step > 0) lines.push(`wait ${BURST_MS - PRESS_MS}`)
      mark('rapid', key)
      press(key)
    }
    dump(PRESS_MS)
  }
  for (const key of ['down', 'up', 'down', 'up'] as const) tap('vertical', key)
  const hold = (key: 'left' | 'right', held: number) => {
    mark('hold', key)
    poster = 0
    lines.push(`down ${KEYS[key]}`, `wait ${REPEAT_AFTER_MS}`)
    for (let repeat = 1; ; repeat++) {
      lines.push(`repeat ${KEYS[key]} ${repeat}`)
      if (REPEAT_AFTER_MS + repeat * REPEAT_EVERY_MS > held) break
      lines.push(`wait ${REPEAT_EVERY_MS}`)
    }
    lines.push(`up ${KEYS[key]}`)
    dump(0)
  }
  hold('right', 1500)
  mark('ok', 'select')
  press('select')
  lines.push('wait 3000')
  press('back')
  dump(PRESS_MS - 1000)
  // About one title for two repeats: short enough to stay off the menu.
  hold('left', 800)
  return lines.join('\n') + '\n'
}

/** After `key`, the first frame from which every frame stays like the
 * trial's end in the ring, the words and the picture: where a held arrow or
 * the opening came to rest. */
export function settledAt(key: number, looks: Look[]): Moment | undefined {
  const after = looks.filter((each) => each.at >= key)
  const like = (each: Look) =>
    each.ring <= SAME && each.words.end <= SAME && each.picture.end <= SAME
  let first: Look | undefined
  for (const each of after) first = like(each) ? (first ?? each) : undefined
  return first && moment(first)
}

/** The recorder misses frames when the device is busy (a third of the app's
 * presentations in a busy launch). The earliest app presentation after the
 * frame before the focus frame, up to the focus frame's own: the soonest the
 * ring can have come to the new title. */
export function earliestPresent(
  presents: number[],
  previous: number | undefined,
  focus: number,
) {
  return (
    presents.find(
      (present) => present > (previous ?? -Infinity) && present <= focus,
    ) ?? focus
  )
}

/** The screen's pixels, after the header of a raw `screencap`. */
const PIXELS = 'screencap | tail -c +17'

/** Pixels beside each other on a 1920-wide screen, 4 bytes each. */
const strip = (x: number, y: number, wide: number) => ({
  from: (y * 1920 + x) * 4,
  bytes: wide * 4,
})

type Strip = ReturnType<typeof strip>

/** The picture of the open profile, in the closed menu. */
export const PROFILE_STRIP = strip(96, 272, 64)

/** On a good screenshot of the picker, the left of the ring and the picture
 * inside it: a title's art shows behind the rest, and one profile more moves
 * them all. */
export function pickerStrips(pixels: Uint8Array, tolerance = 0) {
  const y = 282
  const ringed = (x: number) =>
    [246, 239, 242].every((value, at) => {
      return (
        Math.abs((pixels[(y * 1920 + x) * 4 + at] ?? -1) - value) <= tolerance
      )
    })
  const sides: number[] = []
  for (let x = 1; x < 1914 && sides.length < 2; x++)
    if (
      !ringed(x - 1) &&
      [0, 1, 2, 3, 4, 5].every((more) => ringed(x + more)) &&
      !ringed(x + 6)
    )
      sides.push(x)
  const [left, right] = sides
  if (left === undefined || right === undefined)
    throw new Error('The good picker has no ring on a profile')
  // The gap on each side of the picture is 6 wide, and its edge is blended.
  return {
    ring: strip(left, y, 6),
    picker: strip(left + 12, y, right - left - 18),
  }
}

/** `plan` with a look at the screen before its first key, which has to land on
 * the good profile picker, and before its second, when the profile that opened
 * has to be the expected one. The presser stops at the first look that differs:
 * out of step, the keys once entered another person's profile (#4703). They are
 * strips of the good screenshots, with their MD5 sums. */
export function guardedPlan(
  plan: string,
  looks: Record<'ring' | 'picker' | 'profile', Strip & { sum: string }>,
  aftmm = false,
) {
  const look = (name: keyof typeof looks) => {
    const { from, bytes, sum } = looks[name]
    // API 25 has a 12-byte header and no head -c. Compare the same pixels.
    if (aftmm)
      return `expect ${name} ${sum} screencap | tail -c +${from + 13} | dd bs=1 count=${bytes} 2>/dev/null | md5sum`
    return `expect ${name} ${sum} ${PIXELS} | tail -c +${from + 1} | head -c ${bytes} | md5sum`
  }
  const checks = [[look('ring'), look('picker')], [look('profile')]]
  return plan
    .split('\n')
    .flatMap((line, at, lines) => {
      const key = lines[at + 1]?.startsWith('down ')
      // Before the mark, where the key has one.
      const first = line.startsWith('mark ') && key
      const bare =
        line.startsWith('down ') && !lines[at - 1]?.startsWith('mark ')
      const check = first || bare ? checks.shift() : undefined
      return check ? [...check, line] : [line]
    })
    .join('\n')
}

/** The look a run stopped at, with no key pressed after it. */
export const stoppedAt = (log: string) => /^stopped (\w+)/m.exec(log)?.[1]

/** Native evidence for single taps. Neither the draw nor a matching buffer
 * proves the pixels on the TV. Keep unobserved stages in the denominator. */
export function ringTimings(log: string) {
  const events = new Map<
    number,
    { code?: number; dispatch?: number; focus?: number; draw?: number }
  >()
  const frames = new Map<number, { sync: number; swap: number; end: number }>()
  const buffers = new Map<string, { at: number; present: number }>()
  const taps: { trial: number; down: number; key: number; code: number }[] = []
  let columns: string[] = []
  let trial: number | undefined
  for (const line of log.split(/\r?\n/)) {
    if (line.startsWith('mark ')) {
      const match = /^mark trial (\d+) (first|tap) /.exec(line)
      trial = match ? Number(match[1]) : undefined
    }
    const key = /^key down (21|22) 0 (\d+) (\d+)$/.exec(line)
    if (key && trial !== undefined) {
      taps.push({
        trial,
        code: Number(key[1]),
        down: Number(key[2]),
        key: Number(key[3]),
      })
      trial = undefined
    }
    const event = /^ring (key|focus|draw) (\d+) (\d+) (\d+)$/.exec(line)
    if (event) {
      const id = Number(event[2])
      const item = events.get(id) ?? {}
      const at = Number(event[3])
      if (event[1] === 'key') {
        item.code = Number(event[4])
        item.dispatch = at
      } else if (event[1] === 'focus') item.focus = at
      else item.draw = at
      events.set(id, item)
    }
    if (line.startsWith('Flags,')) columns = line.split(',')
    if (/^\d+,\d+,/.test(line)) {
      const fields = line.split(',')
      const get = (name: string) => Number(fields[columns.indexOf(name)])
      const draw = get('DrawStart')
      const sync = get('SyncQueued')
      const swap = get('SwapBuffers')
      const end = get('FrameCompleted')
      if (draw > 0 && draw <= sync && sync <= swap && swap <= end)
        frames.set(draw, { sync, swap, end })
    }
    const buffer = /^(\d+)\t(\d+)\t(\d+)$/.exec(line)
    if (buffer && !buffer.slice(1).includes(PENDING)) {
      const desired = Number(buffer[1])
      const present = Number(buffer[2])
      const ready = Number(buffer[3])
      // AFTMM records desired presentation during swap. The GPU fence
      // signals after FrameCompleted. Use it for matching only without a target.
      if (ready > 0 && ready <= present && desired <= present)
        buffers.set(line, { at: desired || ready, present })
    }
  }

  return taps.map(({ trial, down, key, code }) => {
    const event = events.get(key)
    const dispatch =
      event?.code === code && event.dispatch && event.dispatch >= down
        ? event.dispatch
        : undefined
    const focus =
      dispatch && event?.focus && event.focus >= dispatch
        ? event.focus
        : undefined
    const draw =
      focus && event?.draw && event.draw >= focus ? event.draw : undefined
    const matches = [...frames].filter(
      ([start, frame]) => draw && start <= draw && draw <= frame.sync,
    )
    const frame = matches.length === 1 ? matches[0]?.[1] : undefined
    const candidates = [...buffers.values()].filter(
      ({ at }) => frame && at >= frame.swap && at <= frame.end,
    )
    const relative = (at?: number) =>
      at === undefined ? null : (at - down) / 1e6
    return {
      trial,
      dispatchMs: relative(dispatch),
      focusMs: relative(focus),
      drawMs: relative(draw),
      swapMs: relative(frame?.swap),
      completedMs: relative(frame?.end),
      estimatedPresentMs: relative(
        candidates.length === 1 ? candidates[0]?.present : undefined,
      ),
      candidates: candidates.length,
    }
  })
}
