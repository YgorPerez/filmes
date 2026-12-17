// The Marcadores do episódio found in the Impressão do áudio (#1947, map
// #1932): the fallback when IntroDB has none, like Jellyfin's Intro Skipper.
// A fingerprint is one 32-bit point per hop of 1365 samples at 11025 Hz
// (about 8 a second); 0 means nothing is known there (silence, or a part
// the device did not hear). Within a season, a stretch repeated near the
// start of two episodes is the intro, one repeated near their end is the
// credits, and the start of an episode that quotes the body of an earlier
// one is the recap. Another release of the same episode gets the markers
// carried over by aligning the two fingerprints around each one.
import type { EpisodeMarkers, Marker } from './introdb.ts'

/** Points a second: 11025 Hz over a hop of 1365 samples. */
export const POINTS_PER_SECOND = 11025 / 1365

/** Two points of the same sound differ in at most this many bits (a
 * re-encode, another decoder or another sample rate flips a few). */
const MAX_BITS = 6
/** A gap this long inside a run of matching points still joins it. */
const GAP = 3.5
/** Shifts tried per comparison: the ones with the most exact matches. */
const SHIFTS = 6
/** Recap clips are short and many, each at its own shift. */
const RECAP_SHIFTS = 40

const INTRO = { min: 15, max: 150 }
const CREDITS_MIN = 15
const RECAP_MIN = 3
const RECAP_TOTAL = 10
/** The start of an episode, where an intro or a recap may be: a quarter of
 * it, at most this many seconds. */
const START = 15 * 60
/** The end of an episode, where the credits may be, and their longest. */
const END = 8 * 60
const CREDITS_MAX = 6 * 60
/** Where a recap may still be, when no intro bounds it. */
const RECAP_REACH = 5 * 60
/** Around a marker's edge, how much of the other release is aligned. */
const ALIGN = 90

type Fingerprint = {
  /** The file (release), as the resolver names it. */
  file: string
  episode: number
  points: Uint32Array
}

type Range = { from: number; to: number }
type Run = { a: Range; b: Range }

const seconds = (points: number) => points / POINTS_PER_SECOND
const points = (s: number) => Math.round(s * POINTS_PER_SECOND)

function bits(x: number) {
  x -= (x >>> 1) & 0x55555555
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333)
  return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24
}

const clip = (r: Range, length: number): Range => ({
  from: Math.max(0, Math.min(length, r.from)),
  to: Math.max(0, Math.min(length, r.to)),
})

/** The shifts (b − a) with the most points of A's range found exactly in
 * B's range. */
/** Where each point of B's range is, by its value (64 places at most). */
function places(b: Uint32Array, br: Range) {
  const where = new Map<number, number[]>()
  for (let j = br.from; j < br.to; j++) {
    const list = b[j] ? where.get(b[j]) : undefined
    if (!list) {
      if (b[j]) where.set(b[j], [j])
    } else if (list.length < 64) list.push(j)
  }
  return where
}

function shifts(
  a: Uint32Array,
  ar: Range,
  b: Uint32Array,
  br: Range,
  count: number,
) {
  const where = places(b, br)
  const votes = new Map<number, number>()
  for (let i = ar.from; i < ar.to; i++)
    for (const j of where.get(a[i]) ?? [])
      votes.set(j - i, (votes.get(j - i) ?? 0) + 1)
  return [...votes]
    .filter(([, n]) => n >= 3)
    .sort((x, y) => y[1] - x[1] || x[0] - y[0])
    .slice(0, count)
    .map(([s]) => s)
}

/** The stretches where A's range and B's range sound alike, each at least
 * `min` seconds long, longest first. */
function commonRuns(
  a: Uint32Array,
  ar: Range,
  b: Uint32Array,
  br: Range,
  min: number,
  count = SHIFTS,
): Run[] {
  ar = clip(ar, a.length)
  br = clip(br, b.length)
  const gap = points(GAP)
  const runs: Run[] = []
  for (const s of shifts(a, ar, b, br, count)) {
    const from = Math.max(ar.from, br.from - s)
    const to = Math.min(ar.to, br.to - s)
    let start = -1
    let last = -1
    const close = () => {
      if (start >= 0 && seconds(last + 1 - start) >= min)
        runs.push({
          a: { from: start, to: last + 1 },
          b: { from: start + s, to: last + 1 + s },
        })
      start = -1
    }
    for (let i = from; i < to; i++) {
      const x = a[i]
      const y = b[i + s]
      if (!x || !y || bits(x ^ y) > MAX_BITS) continue
      if (start >= 0 && i - last > gap) close()
      if (start < 0) start = i
      last = i
    }
    close()
  }
  return runs.sort(
    (x, y) => y.a.to - y.a.from - (x.a.to - x.a.from) || x.a.from - y.a.from,
  )
}

const marker = (r: Range): Marker => ({
  start: Math.round(seconds(r.from) * 10) / 10,
  end: Math.round(seconds(r.to) * 10) / 10,
})

function startRange(length: number): Range {
  return { from: 0, to: Math.min(points(START), Math.floor(length / 4)) }
}

function endRange(length: number): Range {
  return {
    from: Math.max(0, length - Math.min(points(END), Math.floor(length / 4))),
    to: length,
  }
}

/** The intro: the longest stretch near the start that another episode's
 * start also has. */
function intro(f: Fingerprint, others: Fingerprint[]) {
  let best: Range | undefined
  for (const g of others) {
    const run = commonRuns(
      f.points,
      startRange(f.points.length),
      g.points,
      startRange(g.points.length),
      INTRO.min,
    ).find((r) => seconds(r.a.to - r.a.from) <= INTRO.max)
    if (run && (!best || run.a.to - run.a.from > best.to - best.from))
      best = run.a
  }
  return best
}

/** The credits: the stretch near the end that another episode's end also
 * has, from its start to the end of the file. */
function credits(f: Fingerprint, others: Fingerprint[]) {
  let best: number | undefined
  const end = endRange(f.points.length)
  if (end.to - end.from < points(CREDITS_MIN)) return
  for (const g of others) {
    const run = commonRuns(
      f.points,
      end,
      g.points,
      endRange(g.points.length),
      CREDITS_MIN,
    )[0]
    if (run && (best === undefined || run.a.from < best)) best = run.a.from
  }
  if (best === undefined || seconds(f.points.length - best) > CREDITS_MAX)
    return
  return { from: best, to: f.points.length }
}

const overlaps = (r: Range, other: Range | undefined) =>
  other !== undefined && r.from < other.to && r.to > other.from

/** The clips of F's first `reach` points found in the body of an earlier
 * episode: not in its intro nor its credits. */
function quotes(
  f: Fingerprint,
  reach: number,
  earlier: Fingerprint[],
  known: Map<string, { intro?: Range; credits?: Range }>,
) {
  return earlier.flatMap((g) => {
    const own = known.get(g.file)
    return commonRuns(
      f.points,
      { from: 0, to: reach },
      g.points,
      { from: 0, to: g.points.length },
      RECAP_MIN,
      RECAP_SHIFTS,
    )
      .filter(
        (run) => !overlaps(run.b, own?.intro) && !overlaps(run.b, own?.credits),
      )
      .map((run) => run.a)
  })
}

/** How much of the span the clips cover, in seconds. */
function covered(clips: Range[], span: Range) {
  const heard = new Uint8Array(span.to - span.from)
  for (const c of clips) heard.fill(1, c.from - span.from, c.to - span.from)
  return seconds(heard.reduce((n, x) => n + x, 0))
}

/** The recap: the start of the episode (before its intro, or the first
 * minutes) made of clips of earlier episodes' bodies. */
function recap(
  f: Fingerprint,
  earlier: Fingerprint[],
  known: Map<string, { intro?: Range; credits?: Range }>,
  before: Range | undefined,
) {
  const reach = before?.from ?? Math.min(points(RECAP_REACH), f.points.length)
  if (reach < points(RECAP_TOTAL)) return
  const clips = quotes(f, reach, earlier, known)
  if (!clips.length) return
  const span = {
    from: Math.min(...clips.map((c) => c.from)),
    to: Math.min(reach, Math.max(...clips.map((c) => c.to))),
  }
  return covered(clips, span) >= RECAP_TOTAL ? span : undefined
}

/** Where B's point for A's point `at` is: the shift of the best alignment of
 * A around it, or undefined when B has no such stretch. */
function carried(a: Uint32Array, b: Uint32Array, at: number) {
  const reach = points(ALIGN)
  const window = { from: at - reach, to: at + reach }
  const run = commonRuns(a, window, b, { from: 0, to: b.length }, 10)[0]
  return run && run.b.from - run.a.from + at
}

/** Moves a release's markers to another release of the same episode. */
export function carryMarkers(
  from: Fingerprint,
  markers: EpisodeMarkers,
  to: Fingerprint,
): EpisodeMarkers {
  const moved: EpisodeMarkers = {}
  for (const kind of ['recap', 'intro', 'credits'] as const) {
    const m = markers[kind]
    if (!m) continue
    const start = carried(from.points, to.points, points(m.start))
    const end =
      kind === 'credits'
        ? to.points.length
        : carried(from.points, to.points, points(m.end))
    if (start !== undefined && end !== undefined && end > start)
      moved[kind] = marker({ from: start, to: end })
  }
  return moved
}

/** The markers of each file of a season, from all its fingerprints: found
 * against the other episodes, or else carried over from another release of
 * the same episode. A file with none is left out. */
export function seasonMarkers(files: Fingerprint[]) {
  const found = new Map<
    string,
    { intro?: Range; credits?: Range; recap?: Range }
  >()
  for (const f of files) {
    const others = files.filter((g) => g.episode !== f.episode)
    found.set(f.file, { intro: intro(f, others), credits: credits(f, others) })
  }
  for (const f of files) {
    const own = found.get(f.file)!
    const earlier = files.filter((g) => g.episode < f.episode)
    own.recap = recap(f, earlier, found, own.intro)
  }
  const markers = new Map<string, EpisodeMarkers>()
  for (const f of files) markers.set(f.file, asMarkers(found.get(f.file)!))
  for (const f of files)
    for (const g of files)
      if (g.file !== f.file && g.episode === f.episode)
        carryMissing(g, found.get(g.file)!, f, markers.get(f.file)!)
  return new Map([...markers].filter(([, m]) => Object.keys(m).length))
}

const KINDS = ['recap', 'intro', 'credits'] as const

function asMarkers(found: Partial<Record<(typeof KINDS)[number], Range>>) {
  const m: EpisodeMarkers = {}
  for (const kind of KINDS) if (found[kind]) m[kind] = marker(found[kind])
  return m
}

/** Gives F the markers it lacks that G, another release, found. */
function carryMissing(
  g: Fingerprint,
  theirs: Partial<Record<(typeof KINDS)[number], Range>>,
  f: Fingerprint,
  m: EpisodeMarkers,
) {
  const missing = asMarkers(
    Object.fromEntries(KINDS.filter((k) => !m[k]).map((k) => [k, theirs[k]])),
  )
  Object.assign(m, carryMarkers(g, missing, f))
}
