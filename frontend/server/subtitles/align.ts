import { fitTimes, placed, type Placement } from './fit'
import { FILM } from './frame-rate'

// Text-to-text subtitle sync (#1943): a subtitle found only by the title's
// IMDb id is moved onto the timing of one that matched the file by its hash.
// Like alass, it reads only when each line shows, never the media nor the
// words, so two languages align as well as one. fit.ts finds where the lines
// go (#5459). `align` is for the speech: it looks for the frame-rate change and
// the shift that make the lines overlap the most with it.

/** A line's time on screen, in ms. */
export type Span = { start: number; end: number }

/** How a subtitle's times move: `t × ratio + offset`. */
export type Alignment = { ratio: number; offset: number; score: number }

const TIME = /(?:(\d+):)?(\d{1,2}):(\d{2})\.(\d{3})/
const TIMING = new RegExp(`^(${TIME.source})\\s+-->\\s+(${TIME.source})(.*)$`)

function ms(stamp: string) {
  const [, h, m, s, milli] = TIME.exec(stamp)!
  return (
    ((Number(h ?? 0) * 60 + Number(m)) * 60 + Number(s)) * 1000 + Number(milli)
  )
}

function stamp(at: number) {
  const t = Math.max(0, Math.round(at))
  const pad = (n: number, size = 2) => String(n).padStart(size, '0')
  return `${pad(Math.floor(t / 3_600_000))}:${pad(Math.floor(t / 60_000) % 60)}:${pad(Math.floor(t / 1000) % 60)}.${pad(t % 1000, 3)}`
}

/** When each line of a WebVTT file shows. */
export function spans(vtt: string): Span[] {
  return vtt.split('\n').flatMap((line) => {
    const timing = TIMING.exec(line.trim())
    if (!timing) return []
    const start = ms(timing[1]!)
    const end = ms(timing[6]!)
    return end > start ? [{ start, end }] : []
  })
}

/** The file with every line where `move` puts it; one it gives no place, or
 * that would end before the film starts, is dropped. */
function retimed(vtt: string, move: (line: Span) => Span | null) {
  return vtt
    .split('\n\n')
    .flatMap((block) => {
      const lines = block.split('\n')
      const at = lines.findIndex((line) => TIMING.test(line.trim()))
      if (at < 0) return [block]
      const timing = TIMING.exec(lines[at]!.trim())!
      const to = move({ start: ms(timing[1]!), end: ms(timing[6]!) })
      if (!to || to.end <= 0) return []
      lines[at] = `${stamp(to.start)} --> ${stamp(to.end)}${timing[11]}`
      return [lines.join('\n')]
    })
    .join('\n\n')
}

/** The file with every time moved by `alignment`. */
export const shifted = (vtt: string, { ratio, offset }: Alignment) =>
  retimed(vtt, ({ start, end }) => ({
    start: start * ratio + offset,
    end: end * ratio + offset,
  }))

/** The frame-rate changes a release can carry: 23.976, 24 and 25 fps. */
const RATE_TIE = 0.02
const RATIOS = [1, 25 / FILM, FILM / 25, 24 / FILM, FILM / 24, 25 / 24, 24 / 25]
/** How far apart two releases' lines can be: a longer opening, a logo. */
const REACH = 120_000
/** The shift is found to this precision, in ms. */
const STEP = 10
/** A line longer than this counts this long: a long line weighs no more. */
const LONGEST = 10_000

const clip = (span: Span): Span => ({
  start: span.start,
  end: Math.min(span.end, span.start + LONGEST),
})
const length = (all: Span[]) => all.reduce((t, s) => t + s.end - s.start, 0)

/** How much `moved` (already scaled) overlaps `reference` for every shift in
 * [-REACH, REACH], one value per STEP. Each pair of lines adds a trapezoid
 * in the shift, built from its four corners in a second-difference array. */
function overlaps(reference: Span[], moved: Span[]) {
  const margin = 2 * LONGEST
  const from = -REACH - margin
  const size = Math.ceil((2 * (REACH + margin)) / STEP) + 2
  const corners = new Float64Array(size + 1)
  const corner = (shift: number, weight: number) => {
    const at = Math.round((shift - from) / STEP)
    if (at <= size) corners[Math.max(0, at)]! += weight
  }
  const starts = reference.map((r) => r.start)
  for (const { start: a, end: b } of moved) {
    const la = b - a
    // The reference lines that this one can reach within REACH.
    let j = lowerBound(starts, a - REACH - LONGEST)
    for (; j < reference.length && reference[j]!.start < b + REACH; j++) {
      const { start: c, end: e } = reference[j]!
      const lb = e - c
      const short = Math.min(la, lb)
      corner(c - b, 1)
      corner(c - b + short, -1)
      corner(e - a - short, -1)
      corner(e - a, 1)
    }
  }
  // Two running sums turn the corners into the overlap (in ms) per shift.
  const values = new Float64Array(size)
  let slope = 0
  let value = 0
  for (let i = 0; i < size; i++) {
    value += slope * STEP
    slope += corners[i]!
    values[i] = value
  }
  const first = Math.round((-REACH - from) / STEP)
  return { values, first, last: first + Math.round((2 * REACH) / STEP), from }
}

function lowerBound(sorted: number[], target: number) {
  let low = 0
  let high = sorted.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (sorted[middle]! < target) low = middle + 1
    else high = middle
  }
  return low
}

/** The frame-rate change and shift that lay `incoming` over `reference`
 * best: how much of the shorter file then overlaps (0 to 1, `score`), how
 * much it overlaps as it is (`before`), and at a typical shift (`typical`,
 * the median), which says how much any shift overlaps by chance. */
export function align(
  reference: Span[],
  incoming: Span[],
  checkAmbiguity = false,
  previous?: Pick<Alignment, 'ratio' | 'offset'>,
  preferred?: number,
) {
  const ref = reference.map(clip).sort((x, y) => x.start - y.start)
  const own = incoming.map(clip)
  const total = Math.min(length(ref), length(own))
  let best: Alignment = { ratio: 1, offset: 0, score: 0 }
  const peaks: Alignment[] = []
  let prior = 0
  let before = 0
  let typical = 0
  if (!total) return { ...best, prior, before, typical, ambiguous: false }
  // Score the preferred conversion last, against the best unrestricted fit.
  const ratios = preferred
    ? [...RATIOS.filter((r) => r !== preferred), preferred]
    : RATIOS
  for (const ratio of ratios) {
    const moved = own.map((s) => ({
      start: s.start * ratio,
      end: s.end * ratio,
    }))
    const { values, first, last, from } = overlaps(ref, moved)
    if (previous?.ratio === ratio && Math.abs(previous.offset) <= REACH)
      prior = values[Math.round((previous.offset - from) / STEP)]! / total
    if (ratio === 1) before = values[Math.round(-from / STEP)]! / total
    // Only the opening can use a two-point tie break. Rechecks follow
    // the strongest speech evidence and compare it to the previous fit.
    let threshold =
      best.score - (ratio === preferred && !previous ? RATE_TIE : 0)
    let won = false
    for (let i = first; i <= last; i++) {
      const score = values[i]! / total
      if (score > threshold) {
        threshold = score
        best = { ratio, offset: from + i * STEP, score }
        won = true
      }
    }
    if (checkAmbiguity)
      collectPeaks(peaks, ratio, values, first, last, from, total, best.score)
    if (won) typical = median(values.subarray(first, last + 1)) / total
  }
  const middle = ref[ref.length >> 1]!.start
  const original = (fit: Alignment) => (middle - fit.offset) / fit.ratio
  const ambiguous = peaks.some(
    (peak) =>
      peak.score >= best.score - GAIN &&
      Math.abs(original(peak) - original(best)) > 1500,
  )
  return { ...best, prior, before, typical, ambiguous }
}

// Retain competing offsets across rates, including the tie-break margin.
function collectPeaks(
  peaks: Alignment[],
  ratio: number,
  values: Float64Array,
  first: number,
  last: number,
  from: number,
  total: number,
  score: number,
) {
  for (let i = first; i <= last; i++) {
    if (
      values[i]! / total >= score - GAIN - RATE_TIE &&
      values[i]! > values[i - 1]! &&
      values[i]! >= values[i + 1]!
    )
      peaks.push({ ratio, offset: from + i * STEP, score: values[i]! / total })
  }
}

function median(values: Float64Array) {
  const sorted = Float64Array.from(values).sort()
  return sorted[sorted.length >> 1]!
}

/** A better fit than the file as it is must win by this much of the
 * overlap: two files that already agree stay as they are. */
export const GAIN = 0.05
/** How far around the time a re-sync is asked from its lines count. */
const AROUND = 5 * 60_000
/** Fewer lines than this around that time: the whole file counts. */
const FEWEST = 20

/** The lines that count when a re-sync is asked from `from` (ms, the
 * incoming file's time, #2048): those within AROUND of it, and the
 * reference's within the reach of a shift; all of them when `from` is not
 * given or too few lines are near it. */
export function around(reference: Span[], incoming: Span[], from?: number) {
  if (from === undefined) return { reference, incoming }
  const near = (span: Span, reach: number) =>
    span.end >= from - reach && span.start <= from + reach
  const own = incoming.filter((span) => near(span, AROUND))
  const theirs = reference.filter((span) => near(span, AROUND + REACH))
  return own.length < FEWEST || theirs.length < FEWEST
    ? { reference, incoming }
    : { reference: theirs, incoming: own }
}

/** Two fits that put a line this near each other agree, in ms. */
const AGREE = 300

/** The fit of a whole subtitle, or, asked again from `from` (#2048), the one
 * of the lines around it when that puts them elsewhere: a cut the whole fit
 * got wrong, not one it already has right. */
async function fitOf(theirs: Span[], own: Span[], from?: number) {
  const whole = await fitTimes(theirs, own)
  const lines = around(theirs, own, from)
  if (from === undefined || lines.incoming === own) return whole
  const near = await fitTimes(lines.reference, lines.incoming)
  if (near.answer === 'unsure') return whole
  const [here, there] = [near, whole].map((fit) =>
    fit.answer === 'fitted' ? placed(fit, from) : from,
  )
  const agree =
    whole.answer !== 'unsure' &&
    typeof here === 'number' &&
    typeof there === 'number' &&
    Math.abs(here - there) <= AGREE
  return agree ? whole : near
}

/** The file with every line where `placement` shows it. */
export const placedLines = (vtt: string, placement: Placement) =>
  retimed(vtt, ({ start, end }) => {
    const at = placed(placement, start)
    return at === null
      ? null
      : { start: at, end: at + (end - start) * placement.ratio }
  })

/** `incoming` moved onto the timing of `reference`, each part of another cut
 * by its own shift (#5459), or as it was when it is right or no fit is sure;
 * with `from`, fitted around that time (#2048). And the fit. */
export async function fittedTo(
  reference: Span[],
  incoming: string,
  from?: number,
) {
  const fit = await fitOf(reference, spans(incoming), from)
  const vtt = fit.answer === 'fitted' ? placedLines(incoming, fit) : incoming
  return { vtt, fit }
}

export const synced = async (
  reference: string,
  incoming: string,
  from?: number,
) => (await fittedTo(spans(reference), incoming, from)).vtt
