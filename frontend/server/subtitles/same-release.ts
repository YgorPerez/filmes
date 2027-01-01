// Whether subtitles made for the same kind of release agree on the time
// (#5461): when they do, their time stands for that of the file, and the
// others are fitted to it. A release name is a guess, and one error can be in
// many files, so what counts is that two were timed apart:
//
// - they agree in their own clocks, over the whole film, with nothing moved:
//   two that only agree after a shift share the shift, not a proof of it;
// - one copied from the other, or both from a third, are one: the same shift
//   to the frame from line to line, which people timing by ear never give;
// - one that disagrees is enough to say nothing.
//
// What is left, two people who timed for the same other release and named it
// alike, only the speech can tell: the answer is never said to be `synced`.
import type { Span } from './align'
import { type Fit, fitTimes, placed } from './fit'

/** Two starts this near are the same time, in ms. */
const AGREE = 400
/** The times compared, spread over the lines. */
const TIMES = 20
/** The part of the lines at each end the fit may not cover: credits. */
const ENDS = 0.1

/** Lines are compared in runs of this many: a copy can be moved by parts. */
const RUN = 40
/** The same line in two subtitles starts within this. */
const NEAR = 1000
/** Shifts this near are one: half a frame. */
const SAME_SHIFT = 20
/** The part of a run at one shift that makes a copy. On public subtitles that
 * agree, those timed apart have 0.1 to 0.4 and copies 0.5 to 1. */
const COPY = 0.4

const startsOf = (lines: Span[]) =>
  lines.map((l) => l.start).sort((a, b) => a - b)

const at = (starts: number[], part: number) =>
  starts[Math.round(part * (starts.length - 1))]!

/** Whether the fit leaves the lines where they are, all over the film. */
function stays(fit: Fit, starts: number[], reference: number[]) {
  if (fit.answer === 'unsure') return false
  const [from, to] = fit.covers
  if (
    [starts, reference].some((s) => at(s, ENDS) < from || at(s, 1 - ENDS) > to)
  )
    return false
  if (fit.answer === 'right') return true
  return Array.from({ length: TIMES + 1 }, (_, i) =>
    at(starts, i / TIMES),
  ).every((time) => {
    const to = placed(fit, time)
    return to !== null && Math.abs(to - time) <= AGREE
  })
}

/** How far each line of `one` is from the nearest of `other`. */
function shiftsOf(one: number[], other: number[]) {
  let j = 0
  return one.flatMap((start) => {
    while (
      j < other.length - 1 &&
      Math.abs(other[j + 1]! - start) <= Math.abs(other[j]! - start)
    )
      j++
    const shift = other[j]! - start
    return Math.abs(shift) <= NEAR ? [shift] : []
  })
}

/** The most of `shifts` that are one shift. */
function atOne(shifts: number[]) {
  const sorted = shifts.toSorted((a, b) => a - b)
  let first = 0
  let most = 0
  for (const [i, shift] of sorted.entries()) {
    while (shift - sorted[first]! > SAME_SHIFT) first++
    most = Math.max(most, i - first + 1)
  }
  return most
}

/** Whether two subtitles that agree have one timing between them. */
function copied(a: number[], b: number[]) {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a]
  const shifts = shiftsOf(short, long)
  let same = 0
  for (let i = 0; i < shifts.length; i += RUN)
    same += atOne(shifts.slice(i, i + RUN))
  return same >= COPY * shifts.length
}

export type Agreement = 'agree' | 'one' | 'disagree'

/** Whether all of `subtitles` have the same time, and at least two of them
 * were timed apart; `one` when they are copies of one, or fewer than two. */
export async function agreement(subtitles: Span[][]): Promise<Agreement> {
  const [first, ...others] = subtitles
  if (!first || !others.length) return 'one'
  const all = subtitles.map(startsOf)
  for (const [i, other] of others.entries())
    if (!stays(await fitTimes(first, other), all[i + 1]!, all[0]!))
      return 'disagree'
  return all.some((a, i) => all.slice(i + 1).some((b) => !copied(a, b)))
    ? 'agree'
    : 'one'
}
