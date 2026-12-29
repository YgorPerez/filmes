// How a subtitle's times fall on those of a reference (#5459): the file's own
// lines, a subtitle made for the file, or others that agree. It reads only when
// each line starts, so a reference without durations, or in a language that
// splits its lines in another way, serves as well. Speech heard in a full mix
// starts too loosely for this, and is answered with `unsure`.
//
// Every place a line can go has a likelihood: how much better a reference line
// starting near it is explained by "it is the same line" than by chance, given
// how often lines start around there. The fit is the rate and the offsets that
// add up to the most; each change of offset has to pay for itself, as in any
// segmentation with a split penalty.
import type { Piece, Placement } from '@filmes/finder/subtitle-fit'
import { FILM } from './frame-rate'

export { placed, type Piece, type Placement } from '@filmes/finder/subtitle-fit'

type Start = { start: number }

/** How sure an answer is, to log it and to compare two of them. */
type Sureness = {
  /** The log of how much likelier than chance the fit is. */
  evidence: number
  /** The part of the lines the reference covers that it explains, 0 to 1. */
  share: number
  /** The stretch of the subtitle, in its own time, that has evidence. */
  covers: [from: number, to: number]
  /** How far off the lines may be an hour outside `covers`, in ms: by the
   * other rates that explain this stretch nearly as well. 0 when none does. */
  drift: number
}

export type Fit =
  | (Placement & Sureness & { answer: 'fitted' })
  | (Sureness & { answer: 'right' })
  | { answer: 'unsure'; why: 'few lines' | 'too many lines' }
  | { answer: 'unsure'; why: 'no clear fit'; evidence: number; share: number }

/** The rates a release carries, by how much likelier each is beforehand. */
const RATES: [ratio: number, prior: number][] = [
  [1, 4],
  [25 / FILM, 1],
  [FILM / 25, 1],
  [24 / FILM, 0],
  [FILM / 24, 0],
  [25 / 24, 0],
  [24 / 25, 0],
]
/** The furthest a line goes: a cut with this much more or less before it. */
const REACH = 20 * 60_000
const HOUR = 3_600_000
/** No film is this long: a later time is a broken one. */
const LONGEST = 8 * HOUR
/** Fewer starts than this say nothing; no film has more than MOST. */
const FEWEST = 20
const MOST = 6000

/** The likelihood of each place is read from a table with this step, in ms. */
const CELL = 20
/** How far the same line starts in two subtitles: it falls by e each SPREAD. */
const SPREAD = 150
const FAR = 1200
/** How many of the lines have their equal in the reference. */
const SAME = 0.7
/** How often lines start is counted this far around each second. */
const AROUND = 30_000
/** The reference says nothing about a stretch this long without a line. */
const SILENCE = 90_000

/** Offsets are looked for by this many lines at a time, at this step, and
 * this many of each stretch are tried when they explain it by WORTH. */
const STRETCH = 40
const BIN = 100
const TRIED = 6
const WORTH = 8
/** What a change of offset has to gain, and a run of lines left out. */
const SPLIT = 18
const LEAVE = 6

/** What an answer needs: this evidence, more than any other place by LEAD,
 * and this part of the lines explained. */
const EVIDENCE = 28
const LEAD = 14
const SHARE = 0.45
/** Two places this near are the same one. */
const SAME_PLACE = 1000
/** A subtitle this near its own time is right, and stays. */
const OWN_TIME = 300

/** Lets other requests run when this one has held the server for a while. */
function breather() {
  let since = performance.now()
  return async () => {
    if (performance.now() - since < 8) return
    await new Promise((resolve) => setImmediate(resolve))
    since = performance.now()
  }
}
type Breather = ReturnType<typeof breather>

/** When lines start, in order; lines shown together count once, and a broken
 * time does not count. */
function startsOf(lines: Start[]) {
  const sorted = lines.map((l) => l.start).sort((a, b) => a - b)
  let last = -Infinity
  return sorted.filter((at) => {
    if (at - last < BIN || at < 0 || at > LONGEST) return false
    last = at
    return true
  })
}

/** How near the reference's lines start to each cell of the film. */
function nearness(reference: number[]) {
  const size = Math.ceil((reference.at(-1)! + FAR) / CELL) + 1
  const table = new Float32Array(size)
  for (const start of reference) {
    const first = Math.max(0, Math.ceil((start - FAR) / CELL))
    const last = Math.min(size - 1, Math.floor((start + FAR) / CELL))
    for (let i = first; i <= last; i++)
      table[i]! += Math.exp(-Math.abs(i * CELL - start) / SPREAD)
  }
  return table
}

/** The log-likelihood of a line starting at each time of the film; 0, which
 * says nothing, where the reference has no lines. */
function likelihoods(reference: number[]) {
  const table = nearness(reference)
  let low = 0
  let high = 0
  let next = 0
  for (let i = 0; i < table.length; i++) {
    const at = i * CELL
    while (reference[low]! < at - AROUND) low++
    while (reference[high]! <= at + AROUND) high++
    while (reference[next]! <= at) next++
    const before = reference[next - 1] ?? -Infinity
    const after = reference[next] ?? Infinity
    const near = Math.min(at - before, after - at) <= FAR
    if (!near && after - before > SILENCE) table[i] = 0
    else {
      const often = Math.max(1, high - low) / (2 * AROUND)
      table[i] = Math.log(1 - SAME + (SAME * table[i]!) / (2 * SPREAD * often))
    }
  }
  return (at: number) => table[Math.round(at / CELL)] ?? 0
}
type Likelihood = ReturnType<typeof likelihoods>

/** The offsets that lay `lines` on the reference best, by how many starts
 * meet at each. */
function offsetsOf(lines: number[], reference: number[], likely: Likelihood) {
  const met = new Uint16Array((2 * REACH) / BIN + 3)
  let low = 0
  for (const line of lines) {
    while (reference[low]! < line - REACH) low++
    for (let j = low; j < reference.length; j++) {
      const bin = Math.round((reference[j]! - line + REACH) / BIN) + 1
      if (bin > met.length - 2) break
      met[bin]!++
    }
  }
  const best: { bin: number; count: number }[] = []
  for (let bin = 1; bin < met.length - 1; bin++) {
    const count = met[bin - 1]! + 2 * met[bin]! + met[bin + 1]!
    if (count <= (best[TRIED - 1]?.count ?? 0)) continue
    best.push({ bin, count })
    best.sort((a, b) => b.count - a.count)
    best.length = Math.min(best.length, TRIED)
  }
  return best
    .map(({ bin }) => (bin - 1) * BIN - REACH)
    .filter((offset) => sum(lines, offset, likely) >= WORTH)
}

const sum = (lines: number[], offset: number, likely: Likelihood) =>
  lines.reduce((total, line) => total + likely(line + offset), 0)

/** A run of lines at one offset: `first` to `last`, by index. */
type Run = { first: number; last: number; offset: number }

/** The likeliest state of the last line, each state being one of `offsets` or,
 * after them, left out, with every change paid for; and `from`, the state each
 * one came from. An opening that nothing explains better than a change costs is
 * left out: at an offset so far that it falls before the film, where nothing is
 * known, or meets a few lines by chance, it would cost less than that. */
function walked(lines: number[], offsets: number[], likely: Likelihood) {
  const count = offsets.length
  const OUT = count
  // Where each line's state came from: the state of the line before it.
  const from = new Uint16Array(lines.length * (count + 1))
  let score = new Float64Array(count + 1)
  score[OUT] = -LEAVE
  let top = 0
  const likeliest = (least = -Infinity) =>
    score[top]! >= Math.max(least, score[OUT]!) ? top : OUT
  for (const [i, line] of lines.entries()) {
    const now = new Float64Array(count + 1)
    const source = likeliest(SPLIT)
    const changed = i ? score[source]! - SPLIT : -Infinity
    let best = 0
    for (let k = 0; k < count; k++) {
      const stays = score[k]! >= changed
      from[i * (count + 1) + k] = stays ? k : source
      now[k] = Math.max(score[k]!, changed) + likely(line + offsets[k]!)
      if (now[k]! > now[best]!) best = k
    }
    const out = i ? score[top]! - LEAVE : -Infinity
    from[i * (count + 1) + OUT] = score[OUT]! >= out ? OUT : top
    now[OUT] = Math.max(score[OUT]!, out)
    score = now
    top = best
  }
  const state = likeliest()
  return { from, state, evidence: score[state]! }
}

/** The likeliest way through `lines` with one of `offsets` at each, or left
 * out, paying for every change. */
function runsOf(lines: number[], offsets: number[], likely: Likelihood) {
  const OUT = offsets.length
  const { from, state: last, evidence } = walked(lines, offsets, likely)
  const runs: Run[] = []
  let state = last
  for (let i = lines.length - 1; i >= 0; i--) {
    if (state !== OUT) {
      const run = runs[0]
      const offset = offsets[state]!
      if (run && run.offset === offset) run.first = i
      else runs.unshift({ first: i, last: i, offset })
    }
    state = from[i * (OUT + 1) + state]!
  }
  return { evidence, runs }
}

const known = (score: number) => score > 0

/** The run from the first line it explains to the last, at the offset within
 * one step that explains it best; none when it explains no line. */
function refined(run: Run, lines: number[], likely: Likelihood): Run[] {
  const own = lines.slice(run.first, run.last + 1)
  let best = { offset: run.offset, score: -Infinity }
  for (let by = -2 * BIN; by <= 2 * BIN; by += CELL) {
    const score = sum(own, run.offset + by, likely)
    if (score > best.score) best = { offset: run.offset + by, score }
  }
  const scores = own.map((line) => likely(line + best.offset))
  const first = scores.findIndex(known)
  if (first < 0) return []
  const last = scores.findLastIndex(known)
  return [
    {
      first: run.first + first,
      last: run.first + last,
      offset: best.offset,
    },
  ]
}

type Found = { ratio: number; evidence: number; rank: number; runs: Run[] }

/** The best fit at one rate, and the most any other single place explains. */
async function atRate(
  [ratio, prior]: [number, number],
  own: number[],
  reference: number[],
  likely: Likelihood,
  pause: Breather,
) {
  const lines = own.map((at) => at * ratio)
  const offsets = new Set<number>()
  for (let i = 0; i < lines.length; i += STRETCH / 2) {
    await pause()
    const stretch = lines.slice(i, i + STRETCH)
    for (const offset of offsetsOf(stretch, reference, likely))
      offsets.add(offset)
  }
  if (!offsets.size) return null
  await pause()
  const { evidence, runs } = runsOf(lines, [...offsets], likely)
  const found: Found = {
    ratio,
    evidence,
    rank: evidence + prior,
    runs: runs.flatMap((run) => refined(run, lines, likely)),
  }
  const rival = Math.max(
    0,
    ...[...offsets]
      .filter((o) => runs.every((r) => Math.abs(r.offset - o) > SAME_PLACE))
      .map((offset) => sum(lines, offset, likely)),
  )
  return { found, rival }
}

/** Whether two fits put some line they both explain in two places. */
const apart = (a: Found, b: Found, own: number[]) =>
  a.runs.some((run) =>
    b.runs.some((other) => {
      const ends = [
        Math.max(run.first, other.first),
        Math.min(run.last, other.last),
      ] as const
      return (
        ends[0] <= ends[1] &&
        ends.some(
          (i) =>
            Math.abs(
              own[i]! * (a.ratio - b.ratio) + run.offset - other.offset,
            ) > SAME_PLACE,
        )
      )
    }),
  )

/** Each line's likelihood where the fit puts it: 0 where nothing covers it,
 * and never more than that where the fit leaves it out. */
function explained({ ratio, runs }: Found, own: number[], likely: Likelihood) {
  let r = 0
  return own.map((at, i) => {
    while (r < runs.length - 1 && i >= runs[r + 1]!.first) r++
    const { first, last, offset } = runs[r]!
    const score = likely(at * ratio + offset)
    return i >= first && i <= last ? score : Math.min(score, 0)
  })
}

function shareOf(scores: number[]) {
  const covered = scores.filter((score) => score !== 0)
  return covered.length ? covered.filter(known).length / covered.length : 0
}

/** Where one run gives way to the next, when the film lacks a scene: the last
 * line of `one` that shows, and the first of `next`. Lines of that scene can
 * meet some of the film by chance, so that both runs claim the same stretch of
 * it: it goes to the one that explains it better, line by line. Null when that
 * is all of `one`, which then explains nothing. */
function shared(one: Run, next: Run, lines: number[], likely: Likelihood) {
  let j = one.first
  let kept = 0
  let last = -1
  let rest = sum(lines.slice(next.first, next.last + 1), next.offset, likely)
  let best = { score: -Infinity, last, first: next.first }
  for (let i = next.first; i <= next.last && j <= one.last; i++) {
    const at = lines[i]! + next.offset
    for (; j <= one.last && lines[j]! + one.offset < at; j++) {
      const score = likely(lines[j]! + one.offset)
      if (known(score)) last = j
      kept += score
    }
    if (kept + rest > best.score) best = { score: kept + rest, last, first: i }
    rest -= likely(at)
  }
  return best.last < 0 ? null : best
}

/** The line `next` begins with; null when it leaves nothing to `one`. A scene
 * more in the film falls in the longest pause since the last line that `one`
 * explains. A scene the film lacks leaves its lines behind: `next` begins with
 * the first one that comes after that line. */
function beginning(one: Run, next: Run, lines: number[], likely: Likelihood) {
  if (next.offset < one.offset) {
    const border = shared(one, next, lines, likely)
    if (!border) return null
    const shown = lines[border.last]! + one.offset
    for (let i = one.last + 1; i < border.first; i++)
      if (lines[i]! + next.offset > shown + BIN) return i
    return border.first
  }
  let best = next.first
  for (let i = one.last + 1; i < next.first; i++)
    if (lines[i]! - lines[i - 1]! > lines[best]! - lines[best - 1]!) best = i
  return best
}

/** The runs as pieces; one that goes on at the same place is no new piece. */
function piecesOf({ ratio, runs }: Found, own: number[], likely: Likelihood) {
  const lines = own.map((at) => at * ratio)
  const laid: (Run & { from: number })[] = []
  for (const next of runs) {
    let from: number | null = null
    while (from === null) {
      const one = laid.at(-1)
      if (one && Math.abs(one.offset - next.offset) <= BIN) {
        one.last = next.last
        break
      }
      from = one ? beginning(one, next, lines, likely) : next.first
      if (from === null) laid.pop()
      else laid.push({ ...next, first: from, from })
    }
  }
  return laid.map(({ from, offset }): Piece => ({ from: own[from]!, offset }))
}

/** Whether a player can lay lines by these pieces: each has a place, after the
 * one before it, and none goes further than the fit looks. An answer that is
 * not so never leaves here. */
export const isSane = (pieces: Piece[]) =>
  pieces.length > 0 &&
  pieces.every(
    ({ from, offset }, i) =>
      Number.isFinite(from) &&
      Math.abs(offset) <= REACH + 2 * BIN + CELL &&
      (i === 0 || from > pieces[i - 1]!.from),
  )

/** Fits the lines of a subtitle to the times of a reference. `fitted` and
 * `right` are answers to rely on; `unsure` says to look elsewhere. */
export async function fitTimes(
  reference: Start[],
  subtitle: Start[],
): Promise<Fit> {
  const theirs = startsOf(reference)
  const own = startsOf(subtitle)
  if (theirs.length < FEWEST || own.length < FEWEST)
    return { answer: 'unsure', why: 'few lines' }
  if (theirs.length > MOST || own.length > MOST)
    return { answer: 'unsure', why: 'too many lines' }
  const pause = breather()
  const likely = likelihoods(theirs)
  await pause()
  const tried = []
  for (const rate of RATES)
    tried.push(await atRate(rate, own, theirs, likely, pause))
  const all = tried.filter((t) => t !== null)
  const best = all.reduce<(typeof all)[number] | undefined>(
    (most, t) => (most && most.found.rank >= t.found.rank ? most : t),
    undefined,
  )
  if (!best?.found.runs.length)
    return { answer: 'unsure', why: 'no clear fit', evidence: 0, share: 0 }
  const { found } = best
  const rival = Math.max(
    best.rival,
    ...all
      .filter((t) => t !== best && apart(t.found, found, own))
      .map((t) => t.found.evidence),
  )
  const { evidence } = found
  const scores = explained(found, own, likely)
  const share = shareOf(scores)
  if (evidence < EVIDENCE || evidence - rival < LEAD || share < SHARE)
    return { answer: 'unsure', why: 'no clear fit', evidence, share }
  const near = all.filter((t) => t.found.evidence > evidence - LEAD)
  const sureness: Sureness = {
    evidence,
    share,
    covers: [own[scores.findIndex(known)]!, own[scores.findLastIndex(known)]!],
    drift: Math.max(
      ...near.map((t) => Math.abs(t.found.ratio / found.ratio - 1) * HOUR),
    ),
  }
  const pieces = piecesOf(found, own, likely)
  if (!isSane(pieces)) {
    console.error('subtitles: a fit with pieces out of place was refused')
    return { answer: 'unsure', why: 'no clear fit', evidence, share }
  }
  if (found.ratio === 1 && pieces.every((p) => Math.abs(p.offset) <= OWN_TIME))
    return { answer: 'right', ...sureness }
  return { answer: 'fitted', ratio: found.ratio, pieces, ...sureness }
}
