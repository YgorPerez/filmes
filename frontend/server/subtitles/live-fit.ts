// The fit of a subtitle to the speech a player heard (#5438). It hears little
// of the film: the minutes that play, and short stretches of other parts. So a
// shift has to explain both when somebody talks and when nobody does, over all
// that was heard: a score that only counts the overlap finds one wherever the
// subtitle's lines are dense. fit.ts, for lines that have a clear start, says
// "unsure" of speech heard in a film's mix.
import { clip, length, overlaps, RATIOS, STEP, type Span } from './align'
import { FILM } from './frame-rate'

export type Fit = { ratio: number; offset: number }
type Scored = Fit & { score: number }

/** A subtitle's lines. When they are only those seen so far, the film goes on
 * after the last: `until` says for how long to count on. */
export type Lines = { cues: Span[]; until?: number }

/** One stretch of the film that was listened to, and when it had speech. */
export type Heard = Span & { speech: Span[] }

/** A line stays on screen after its voice ends. Taken this short, it tells the
 * right place from the others best. */
const SPOKEN = 0.7
/** Taken this short, it is best placed where its voice starts: whole it comes
 * some 0.15 s early, and by SPOKEN as much late (#5438). */
const PLACED = 0.85
/** How far that moves a fit, at most. */
const NEARBY = 400
const SHORTEST = 500

/** The spans in order and apart, none longer than a line counts. */
function apart(spans: Span[]) {
  const out: Span[] = []
  for (const span of [...spans].sort((a, b) => a.start - b.start)) {
    const last = out.at(-1)
    if (last && span.start <= last.end) last.end = Math.max(last.end, span.end)
    else out.push({ ...span })
  }
  return out.map(clip)
}

/** When each line is spoken, if that is so much of the time it shows. */
const spoken = (lines: Span[], share: number) =>
  apart(
    lines.map(({ start, end }) => ({
      start,
      end: start + Math.max(SHORTEST, (end - start) * share),
    })),
  )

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

/** The correlation of "somebody talks" with "a line shows" over all that was
 * heard, for each shift: 1 when they are the same, 0 by chance. */
function correlations(heard: Heard[], lines: Span[]) {
  const speech = heard.flatMap((h) => h.speech)
  const { values, first, last, from: origin } = overlaps(speech, lines)
  const size = last - first + 1
  // What the overlap would be by chance, and how much the lines vary.
  const chance = new Float64Array(size)
  const shown = new Float64Array(size)
  let talking = 0
  for (const { start, end, speech: spans } of heard) {
    const total = end - start
    const talk = length(spans) / total
    talking += total * talk * (1 - talk)
    const toStart = covered(lines)
    const toEnd = covered(lines)
    // A later shift looks at earlier lines.
    for (let i = size - 1; i >= 0; i--) {
      const shift = origin + (first + i) * STEP
      const share = (toEnd(end - shift) - toStart(start - shift)) / total
      chance[i]! += total * talk * share
      shown[i]! += total * share * (1 - share)
    }
  }
  const scores = new Float64Array(size)
  // With hardly a line in what was heard, a shift says little.
  for (let i = 0; talking > 0 && i < size; i++)
    scores[i] =
      (values[first + i]! - chance[i]!) /
      Math.sqrt(talking * Math.max(shown[i]!, talking / 4))
  return { scores, from: origin + first * STEP }
}

const scaled = (spans: Span[], ratio: number) =>
  spans.map((s) => ({ start: s.start * ratio, end: s.end * ratio }))

/** The places where the score is higher than just beside them. */
function peaksOf(ratio: number, scores: Float64Array, from: number) {
  const peaks: Scored[] = []
  for (let i = 0; i < scores.length; i++) {
    const score = scores[i]!
    if (score <= 0 || score < (scores[i - 1] ?? 0)) continue
    if (score >= (scores[i + 1] ?? 0))
      peaks.push({ ratio, offset: from + i * STEP, score })
  }
  return peaks
}

/** The fit moved to where the voices start, and how much better it is there
 * than the fit the player has now. */
function placed(fit: Fit, asIs: Fit, heard: Heard[], cues: Span[]) {
  const lines = spoken(cues, PLACED)
  const scoresOf = (ratio: number) => {
    const { scores, from } = correlations(heard, scaled(lines, ratio))
    return (offset: number) => scores[Math.round((offset - from) / STEP)] ?? 0
  }
  const at = scoresOf(fit.ratio)
  let offset = fit.offset - NEARBY
  for (let next = offset; next <= fit.offset + NEARBY; next += STEP)
    if (at(next) > at(offset)) offset = next
  const now = asIs.ratio === fit.ratio ? at : scoresOf(asIs.ratio)
  return { offset, gain: at(offset) - now(asIs.offset) }
}

/** How far apart two fits put what is said at one of `times`, at most. */
const apartBy = (a: Fit, b: Fit, times: number[]) =>
  Math.max(
    ...times.map((time) =>
      Math.abs(((time - a.offset) / a.ratio) * b.ratio + b.offset - time),
    ),
  )

const NONE: Fit = { ratio: 1, offset: 0 }
/** Two places closer than this, wherever it heard, are the same one. */
const SAME_PLACE = 1500
/** A line this near its time is right. */
const IN_TIME = 500
/** A usual rate is kept until another beats it by this much. */
const RATE_TIE = 0.01
/** The release's own rate weighs more, but only until a fit was found. */
const STATED_TIE = 0.04
/** The rates by how often a release carries them. */
const USUAL = [1, 25 / FILM, FILM / 25]

/** The best fit of each rate, with the one to prefer among those that score
 * nearly the same. */
function preferred(peaks: Scored[], stated?: number) {
  const best = new Map<number, Scored>()
  for (const peak of peaks)
    if (peak.score > (best.get(peak.ratio)?.score ?? 0))
      best.set(peak.ratio, peak)
  const highest = Math.max(0, ...[...best.values()].map((s) => s.score))
  const within = (ratio: number | undefined, tie: number) => {
    const found = ratio === undefined ? undefined : best.get(ratio)
    return found && found.score >= highest - tie ? found : undefined
  }
  return (
    within(stated, STATED_TIE) ??
    USUAL.map((ratio) => within(ratio, RATE_TIE)).find(Boolean) ??
    [...best.values()].find((s) => s.score === highest)
  )
}

/** The best fit, how much better it is than any other place, and how much it
 * gains over the fit the player has now (`asIs`). */
function scoredFit(
  heard: Heard[],
  { cues, until = 0 }: Lines,
  asIs: Fit,
  stated?: number,
) {
  const lines = spoken(cues, SPOKEN)
  const peaks: Scored[] = []
  for (const ratio of new Set([...RATIOS, asIs.ratio])) {
    const { scores, from } = correlations(heard, scaled(lines, ratio))
    peaks.push(...peaksOf(ratio, scores, from))
  }
  const found = preferred(peaks, stated)
  if (!found) return null
  const { offset, gain } = placed(found, asIs, heard, cues)
  const best = { ...found, offset }
  const ends = [heard[0]!.start, heard.at(-1)!.end]
  const last = lines.at(-1)!.end * best.ratio + best.offset
  const film = [0, Math.max(last, until)]
  const most = (rival: (peak: Scored) => boolean) =>
    peaks.reduce((top, p) => (rival(p) ? Math.max(top, p.score) : top), 0)
  return {
    best,
    gain,
    elsewhere: most((p) => apartBy(p, best, ends) > SAME_PLACE),
    // Another rate that fits what was heard, and not the rest of the film.
    otherRate: most(
      (p) => p.ratio !== best.ratio && apartBy(p, best, film) > IN_TIME,
    ),
    moves: apartBy(asIs, best, film),
    film,
  }
}
type Found = NonNullable<ReturnType<typeof scoredFit>>

/** The least film heard that can say anything, in ms. In one minute another
 * film's subtitle passed for this one's; in this much, not in 3,907 tries. */
const LEAST = 75_000
/** One piece of evidence, for each so many ms heard and each span of speech:
 * sound that hardly ever changes, as in a noisy copy, says little. */
const PIECE = 3000
/** How much a fit has to stand out: the evidence it explains, times how much
 * better it is than the next place. In 39,983 tries of another film's subtitle
 * on recorded speech the most was 10; it is not to be lowered for a sooner
 * fit (#5438). */
const SURE = 12
function standsOut({ best, elsewhere }: Found, heard: Heard[]) {
  const spans = heard.reduce((count, h) => count + h.speech.length, 0)
  const seconds = Math.min(length(heard), spans * PIECE) / 1000
  return (
    seconds * best.score ** 2 * (best.score / Math.max(elsewhere, 0.05) - 1)
  )
}
/** Another rate has to be this much worse before the best one holds for the
 * whole film. */
const SETTLED = 0.03
/** And from the first to the last it heard has to be this long, in ms: the
 * nearest rates are 0.1% apart, half a second over this. In less, chance made
 * one of them win by SETTLED (#5438). */
const FAR = 8 * 60_000

/** The first fit has to gain this over the subtitle as it is. */
const FIRST_GAIN = 0.05
/** A small error of rate grows over the film: the next one moves for less. */
const NEXT_GAIN = 0.01
/** Less than this is not worth moving a line. */
const CLOSE = 250

type Answer = {
  /** Where to move the subtitle, or null to leave it as it is. */
  fit: Fit | null
  /** The time it then has is right, from the film's start to its end. */
  confirmed: boolean
}
const UNSURE: Answer = { fit: null, confirmed: false }

/** How the speech heard explains the lines; null when it says nothing. */
function explained(
  heard: Heard[],
  lines: Lines,
  previous?: Fit,
  stated?: number,
) {
  const found = scoredFit(
    heard,
    lines,
    previous ?? NONE,
    previous ? undefined : stated,
  )
  if (!found || length(heard) < LEAST) return null
  if (standsOut(found, heard) < SURE) return null
  const settled =
    heard.at(-1)!.end - heard[0]!.start >= FAR &&
    found.best.score >= found.otherRate + SETTLED
  return { ...found, settled }
}

/** What the speech heard says of the fit the player has now (`previous`, or
 * the subtitle's own time). `stated` is the rate the release's names give. */
export function liveFit(
  heard: Heard[],
  lines: Lines,
  previous?: Fit,
  stated?: number,
): Answer {
  const found = explained(heard, lines, previous, stated)
  if (!found) return UNSURE
  const { best, gain, moves, film, settled } = found
  if (moves <= CLOSE) return { fit: null, confirmed: settled }
  if (gain < (previous ? NEXT_GAIN : FIRST_GAIN))
    return { fit: null, confirmed: settled && moves <= IN_TIME }
  // Back to its own time.
  if (apartBy(NONE, best, film) <= CLOSE)
    return { fit: NONE, confirmed: settled }
  return {
    fit: { ratio: best.ratio, offset: best.offset },
    confirmed: settled,
  }
}

/** The least of the film's length from the first to the last heard, and the
 * fewest stretches apart, that tell one cut of the film from another (#5462).
 * Among real subtitles of 16 films, 12 to 45 minutes in a row took one of
 * another cut as often as one time in six. */
const SPREAD = 0.5
const APART = 3

/** One of several subtitles by the same speech (#5462): where its lines go, or
 * undefined when the speech does not explain them. `score` compares it with
 * the others: it is a correlation, whatever the number of lines. `whole`: the
 * time is right all over the film. */
export function fitBySpeech(heard: Heard[], cues: Span[]) {
  const found = explained(heard, { cues })
  if (!found) return undefined
  const { best, film, settled } = found
  const spread = heard.at(-1)!.end - heard[0]!.start
  return {
    fit:
      apartBy(NONE, best, film) <= CLOSE
        ? NONE
        : { ratio: best.ratio, offset: best.offset },
    score: best.score,
    whole: settled && heard.length >= APART && spread >= film[1]! * SPREAD,
  }
}
