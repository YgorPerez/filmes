// The fit of a subtitle to what is heard, or to the file's own subtitles, while
// the film plays (#5438). Little of the film is known then, so a shift has to
// explain both when somebody talks and when nobody does: a score that only
// counts the overlap finds one wherever the subtitle's lines are dense.
import { length, LONGEST, overlaps, RATIOS, STEP, type Span } from './align'
import { FILM } from './frame-rate'

export type Fit = { ratio: number; offset: number }
type Scored = Fit & { score: number }

/** Two places closer than this are the same one. */
const SAME_PLACE = 1500
/** A usual rate is kept until another beats it by this much. */
const RATE_TIE = 0.01
/** The release's own rate weighs more, but only until a fit was found. */
const STATED_TIE = 0.04
/** The rates by how often a release carries them. */
const USUAL = [1, 25 / FILM, FILM / 25]

/** The spans in order and apart, none longer than LONGEST. */
function apart(spans: Span[]) {
  const out: Span[] = []
  for (const span of [...spans].sort((a, b) => a.start - b.start)) {
    const last = out.at(-1)
    if (last && span.start <= last.end) last.end = Math.max(last.end, span.end)
    else out.push({ ...span })
  }
  return out.map((s) => ({
    start: s.start,
    end: Math.min(s.end, s.start + LONGEST),
  }))
}

/** How much of `spans` lies before a time, for times that only go up. */
function covered(spans: Span[]) {
  let at = 0
  let before = 0
  return (time: number) => {
    while (at < spans.length && spans[at]!.end <= time) {
      before += spans[at]!.end - spans[at]!.start
      at++
    }
    const now = spans[at]
    return before + (now && now.start < time ? time - now.start : 0)
  }
}

/** The correlation of "somebody talks" with "a line shows" over the stretch
 * heard, for each shift: 1 when they are the same, 0 by chance. */
function correlations(heard: Span[], lines: Span[]) {
  const from = heard[0]!.start
  const to = heard.at(-1)!.end
  const total = to - from
  const talk = length(heard) / total
  const { values, first, last, from: origin } = overlaps(heard, lines)
  const scores = new Float64Array(last - first + 1)
  const toStart = covered(lines)
  const toEnd = covered(lines)
  // A later shift looks at earlier lines.
  for (let i = last; i >= first; i--) {
    const shift = origin + i * STEP
    const shown = (toEnd(to - shift) - toStart(from - shift)) / total
    const spread = talk * (1 - talk) * shown * (1 - shown)
    // With hardly a line in the stretch, a shift says nothing.
    if (spread > 0 && shown > talk / 4)
      scores[i - first] =
        (values[i]! / total - talk * shown) / Math.sqrt(spread)
  }
  return { scores, from: origin + first * STEP }
}

const scaled = (spans: Span[], ratio: number) =>
  spans.map((s) => ({ start: s.start * ratio, end: s.end * ratio }))

/** The best fit, the best score of any other place, and what `asIs`, the fit
 * the player has now, scores. */
function scoredFit(speech: Span[], cues: Span[], asIs: Fit, stated?: number) {
  const heard = apart(speech)
  const lines = apart(cues)
  const middle = (heard[0]!.start + heard.at(-1)!.end) / 2
  const place = (fit: Fit) => (middle - fit.offset) / fit.ratio
  const at = new Map<number, Scored>()
  const peaks: Scored[] = []
  const ratios = [...new Set([...RATIOS, asIs.ratio])]
  let now = 0
  for (const ratio of ratios) {
    const { scores, from } = correlations(heard, scaled(lines, ratio))
    let best: Scored = { ratio, offset: 0, score: -1 }
    for (let i = 0; i < scores.length; i++) {
      const score = scores[i]!
      if (score <= 0 || score < (scores[i - 1] ?? 0)) continue
      if (score < (scores[i + 1] ?? 0)) continue
      const peak = { ratio, offset: from + i * STEP, score }
      peaks.push(peak)
      if (score > best.score) best = peak
    }
    at.set(ratio, best)
    const shift = Math.round((asIs.offset - from) / STEP)
    if (ratio === asIs.ratio) now = scores[shift] ?? 0
  }
  const highest = Math.max(...[...at.values()].map((s) => s.score))
  const within = (tie: number) => (ratio: number | undefined) =>
    ratio !== undefined && (at.get(ratio)?.score ?? -1) >= highest - tie
  const ratio =
    [stated].find(within(STATED_TIE)) ??
    USUAL.find(within(RATE_TIE)) ??
    ratios.find(within(0))!
  const best = at.get(ratio)!
  const elsewhere = peaks.reduce(
    (most, peak) =>
      Math.abs(place(peak) - place(best)) > SAME_PLACE
        ? Math.max(most, peak.score)
        : most,
    0,
  )
  // How far apart the two times put what is said at the ends of the stretch.
  const apartBy = Math.max(
    ...[heard[0]!.start, heard.at(-1)!.end].map((time) =>
      Math.abs(
        ((time - asIs.offset) / asIs.ratio) * best.ratio + best.offset - time,
      ),
    ),
  )
  return { best, elsewhere, now, apartBy, count: heard.length }
}

const NONE: Fit = { ratio: 1, offset: 0 }
/** The first fit has to gain this over the subtitle as it is. */
const FIRST_GAIN = 0.05
/** A small error of rate grows over the film: the next one moves for less. */
const NEXT_GAIN = 0.01
/** This near its own time, a subtitle goes back to it. */
const OWN_TIME = 300
/** The time a subtitle has is right when the best fit is this near it. */
const IN_TIME = 500

/** Whether a fit is no chance: enough spans explained (`weight`), and no other
 * place nearly as good. The numbers come from ten films at six points of
 * each, with speech misheard and with another film's subtitle (#5438): in
 * 5710 tries no wrong fit passed. A short stretch has to say more. */
function sure({ best, elsewhere, count }: ReturnType<typeof scoredFit>) {
  if (best.score <= 0) return false
  const weight = count * best.score ** 2
  const lead = best.score - elsewhere
  if (weight >= 10 && lead >= 0.06) return true
  if (count < 40) return false
  return (weight >= 7.5 && lead >= 0.08) || (weight >= 5 && lead >= 0.12)
}

/** The fit to move the player to, or null to leave it as it is. `confirmed`:
 * the time it then has is right, and not only the best that is known. */
export function liveFit(
  heard: Span[],
  cues: Span[],
  previous?: Fit,
  stated?: number,
): { fit: Fit | null; confirmed: boolean } {
  const found = scoredFit(heard, cues, previous ?? NONE, stated)
  const { best, now, apartBy } = found
  if (!sure(found)) return { fit: null, confirmed: false }
  if (best.score < now + (previous ? NEXT_GAIN : FIRST_GAIN))
    return { fit: null, confirmed: apartBy <= IN_TIME }
  if (best.ratio === 1 && Math.abs(best.offset) <= OWN_TIME)
    return { fit: previous ? NONE : null, confirmed: true }
  return { fit: { ratio: best.ratio, offset: best.offset }, confirmed: true }
}
