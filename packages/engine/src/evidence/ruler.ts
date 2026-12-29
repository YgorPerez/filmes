import { pythonError, pyRound } from '../compat/text.ts'
import type { Weights } from '../runtime/EngineError.ts'

// Força [strength] and Tipo [kind], the two closed lists every Evidence carries (`evidencia/__init__.py` FORCAS and
// TIPOS, in English).

/** From the weakest to the strongest: the ruler moves along this order. */
export const STRENGTHS = ['weak', 'moderate', 'strong'] as const
export type Strength = (typeof STRENGTHS)[number]

export const KINDS = [
  'metadata',
  'rating',
  'stated',
  'report',
  'review',
  'guess',
] as const
export type Kind = (typeof KINDS)[number]

/** What links two titles in the Catálogo. The taste path reads only the ones of `[path.weight]` (`ContentLink`). */
export type Link =
  | 'director'
  | 'writer'
  | 'series'
  | 'cast'
  | 'genre'
  | 'cinematography'
  | 'producer'
  | 'creator'

/** The level of an old Ajuste [adjustment], read only to fold it into
 * the elo weight of Como o app escolhe (#1300). */
export type Level = 'none' | 'low' | 'normal' | 'high'

// The Força [strength] ruler: how strong each Evidence is, by its Tipo, its value and, for a Declarado or Relato,
// its age (`evidencia/regua.py`, issue #7). Fixed rules; the numbers that are calibrated live in `weights.toml`,
// the percentile cuts of a Nota (#172) and its Decaimento (`decay.ts`, #173) among them. The strength of an
// Evidence comes only from here.

/** MovieLens's "gave 4+" (the item-item neighbourhood and the evaluation's
 * hit), and the stated rating that counts as high ("ama" is 5). A Nota is
 * high by its percentile instead (`isHighRating`). */
export const HIGH_RATING = 4.0
/** A Declarado or Relato older than this many years drops one level. */
export const STATED_YEARS = 2
export const SEEN_STRENGTH: Strength = 'strong'
export const MIN_NEIGHBOR_BASE = 30

/** One level down; weak stays weak. */
export const weaken = (strength: Strength): Strength =>
  STRENGTHS[Math.max(0, STRENGTHS.indexOf(strength) - 1)] ?? strength

/** One level up; strong stays strong. */
export const strengthen = (strength: Strength): Strength =>
  STRENGTHS[Math.min(STRENGTHS.length - 1, STRENGTHS.indexOf(strength) + 1)] ??
  strength

/** The weaker of two; the first on a tie (Python's `min`). */
const weaker = (a: Strength, b: Strength): Strength =>
  STRENGTHS.indexOf(b) < STRENGTHS.indexOf(a) ? b : a

/** +1 when the Fact speaks for the film, -1 against. */
export type Direction = 1 | -1

/** `[rating_percentile]`: the minimum of own Notas and the cut points. */
export type RatingPercentile = Weights['rating_percentile']

/** The Notas a Nota is read against (Escala da Pessoa [rating scale]): how
 * many of each value, on the scale of 0,5 to 5, with the cut points. */
export interface RatingScale {
  readonly counts: ReadonlyMap<number, number>
  readonly cuts: RatingPercentile
  /** Her own Notas, or the MovieLens population's. */
  readonly source: 'own' | 'population'
  /** The average of her own Notas, even on the population's scale; null
   * with none. */
  readonly ownMean: number | null
}

const total = (counts: ReadonlyMap<number, number>): number => {
  let n = 0
  for (const count of counts.values()) n += count
  return n
}

const meanOf = (counts: ReadonlyMap<number, number>): number | null => {
  const n = total(counts)
  if (n === 0) return null
  let sum = 0
  for (const [value, count] of counts) sum += value * count
  return sum / n
}

/** The Pessoa's scale: her own Notas from `min_ratings` on, or with no
 * population to fall back on; the population's below. */
export const ratingScale = (
  own: ReadonlyMap<number, number>,
  population: ReadonlyMap<number, number>,
  cuts: RatingPercentile,
): RatingScale =>
  total(own) >= cuts.min_ratings || total(population) === 0
    ? { counts: own, cuts, source: 'own', ownMean: meanOf(own) }
    : { counts: population, cuts, source: 'population', ownMean: meanOf(own) }

/** Percentil da Nota [rating percentile]: the share of the scale's Notas
 * below `rating`, plus half of the equal ones, from 0 to 1. One half on an
 * empty scale. */
export const ratingPercentile = (
  scale: RatingScale,
  rating: number,
): number => {
  const n = total(scale.counts)
  if (n === 0) return 0.5
  let below = 0
  let equal = 0
  for (const [value, count] of scale.counts) {
    if (value < rating) below += count
    else if (value === rating) equal += count
  }
  return (below + equal / 2) / n
}

// A prediction reads this curve for every rater of every film. Reuse it
// only for the lifetime of the immutable scale that supplied the counts.
const curves = new WeakMap<
  RatingScale,
  ReadonlyArray<readonly [number, number]>
>()

/** The Nota of the scale at percentile `p`, the inverse of
 * `ratingPercentile`: a value of the scale where `p` is its percentile,
 * and between two values the point on the line between them; below the
 * lowest or above the highest, that value. `null` on an empty scale. */
export const ratingAtPercentile = (
  scale: RatingScale,
  p: number,
): number | null => {
  let points = curves.get(scale)
  if (!points) {
    points = [...scale.counts.keys()]
      .sort((a, b) => a - b)
      .map((value) => [value, ratingPercentile(scale, value)] as const)
    curves.set(scale, points)
  }
  const first = points[0]
  const last = points.at(-1)
  if (first === undefined || last === undefined) return null
  if (p <= first[1]) return first[0]
  if (p >= last[1]) return last[0]
  const above = points.findIndex(([, q]) => q >= p)
  const [low, lowP] = points[above - 1]!
  const [high, highP] = points[above]!
  return low + ((high - low) * (p - lowP)) / (highP - lowP)
}

/** Below this many taste neighbours with a rating of the film, they say
 * nothing about it (`tasteNeighborsStrength`). */
export const MIN_TASTE_RATERS = 3

/** The taste neighbours on a film: `raters` of them rated it, the standard
 * deviation of their percentiles is `spread` (0 when they all agree), and
 * they share `overlap` films with the Pessoa on average.
 *
 * Strong with 10+ neighbours, spread up to 0.15 and 30+ films shared;
 * moderate with 5+, spread up to 0.25 and 15+ shared; weak with 3 or more.
 * Fewer than 3 give no Evidence. */
export const tasteNeighborsStrength = (
  raters: number,
  spread: number,
  overlap: number,
): Strength | null => {
  const steps: ReadonlyArray<readonly [Strength, number, number, number]> = [
    ['strong', 10, 0.15, 30],
    ['moderate', 5, 0.25, 15],
    ['weak', MIN_TASTE_RATERS, Infinity, 0],
  ]
  for (const [strength, minRaters, maxSpread, minOverlap] of steps)
    if (raters >= minRaters && spread <= maxSpread && overlap >= minOverlap)
      return strength
  return null
}

/** Nota alta [high rating]: in favour, moderate or strong, by the
 * percentile alone (age and Feedback do not count). */
export const isHighRating = (scale: RatingScale, rating: number): boolean =>
  ratingPercentile(scale, rating) >= scale.cuts.moderate

/** The level of a Nota by its percentile on the Pessoa's scale. */
const ratingLevel = (
  scale: RatingScale,
  rating: number,
): [Strength, Direction] => {
  const p = ratingPercentile(scale, rating)
  const cuts = scale.cuts
  if (p >= cuts.strong) return ['strong', 1]
  if (p >= cuts.moderate) return ['moderate', 1]
  if (p >= cuts.weak) return ['weak', 1]
  if (p >= cuts.weak_against) return ['weak', -1]
  if (p >= cuts.moderate_against) return ['moderate', -1]
  return ['strong', -1]
}

/** Strength and direction of a Nota [rating] on a similar film.
 *
 * By its percentile on the Pessoa's scale and the cuts of
 * `[rating_percentile]`: her top 10% is strong in favour. From a Session's
 * Feedback, it goes up one level, up to strong. Age does not change it: the
 * Decaimento lowers the Nota's contribution instead (`decay.ts`, #173). */
export const ratingStrength = (
  scale: RatingScale,
  rating: number,
  fromFeedback = false,
): readonly [Strength, Direction] => {
  const [strength, direction] = ratingLevel(scale, rating)
  return [fromFeedback ? strengthen(strength) : strength, direction]
}

/** Where a seed rating came from: a Session's Feedback, or an answer to
 * the Perguntas par a par (`notas.par_a_par`). */
export interface SeedOrigin {
  readonly fromFeedback?: boolean
  readonly pairwise?: boolean
}

/** The Tipo of a seed rating: a Nota, or a rating stated by the Pessoa
 * ("love" is 5, "hate" is 1) or told by the Dono. */
export type SeedKind = 'rating' | 'stated' | 'report'

/** Strength and direction of a seed rating of any Tipo. A Nota follows the
 * Nota ruler; a stated or reported one follows the specific Declarado and
 * the Relato rulers. A Nota from a pairwise answer only says which of two
 * films she liked more: weak in favour, whatever its percentile. */
export const seedStrength = (
  kind: SeedKind,
  scale: RatingScale,
  rating: number,
  date: string,
  today: string,
  origin: SeedOrigin = {},
): readonly [Strength, Direction] => {
  if (kind !== 'rating')
    return [statedStrength(kind, true, date, today), rating >= 3 ? 1 : -1]
  if (origin.pairwise === true) return ['weak', 1]
  return ratingStrength(scale, rating, origin.fromFeedback)
}

/** Strength of a Feedback reaction (a Nota or a Relato) on the chosen film.
 *
 * A Nota: the Nota ruler, one level up. A Relato speaks of the film itself,
 * so its Declarado would be specific (strong); the Relato is one level below,
 * drops one more after 2 years and goes up one for coming from Feedback. */
export const feedbackStrength = (
  kind: 'rating' | 'report',
  scale: RatingScale,
  rating: number,
  date: string,
  today: string,
): Strength =>
  kind === 'rating'
    ? ratingStrength(scale, rating, true)[0]
    : strengthen(statedStrength('report', true, date, today))

/** Metadata on the taste path: 3 or more high Notas of the Pessoa on the
 * same node is strong, 2 moderate, 1 weak, up to the link's ceiling. None
 * gives no Evidence. */
export const pathStrength = (
  highRatings: number,
  predicate: string,
): Strength | null => {
  if (highRatings <= 0) return null
  const strength: Strength =
    highRatings >= 3 ? 'strong' : highRatings === 2 ? 'moderate' : 'weak'
  return linkStrength(strength, predicate)
}

/** An actor outside the first 3 IMDb credits (supporting, `principal`
 * false) gives weak at most. Without the film's credits (`null`), the
 * strength stays. */
export const castStrength = (
  strength: Strength,
  principal: boolean | null,
): Strength => (principal === false ? 'weak' : strength)

/** The links the taste path reads; the others left with no measured gain (#3823). */
export type ContentLink = Extract<Link, 'series' | 'cast'>

/** The strongest each content link can be (the Dono's decision of
 * 2026-11-22): the same series says more than the same actor. */
export const LINK_CEILING: Readonly<Record<string, Strength>> = {
  series: 'strong',
  cast: 'moderate',
}

/** The weaker of the given strength (the seed's or the node's) and the
 * link's ceiling. A predicate outside the table has no ceiling. */
export const linkStrength = (strength: Strength, predicate: string): Strength =>
  weaker(strength, LINK_CEILING[predicate] ?? 'strong')

/** The content links whose Evidence needs an IMDb genre in common
 * between the seed and the Candidate (#535). */
const GENRE_CAPPED_LINKS: ReadonlySet<string> = new Set(['cast'])

const DOCUMENTARY = 'Documentary'

/** Whether two films share an IMDb genre. A documentary and a film that is
 * not one share none, whatever else they share. A film without IMDb genres
 * shares one with any film: there is nothing to tell them apart. */
export const sharesGenre = (
  a: ReadonlyArray<string>,
  b: ReadonlyArray<string>,
): boolean => {
  if (a.length === 0 || b.length === 0) return true
  if (a.includes(DOCUMENTARY) !== b.includes(DOCUMENTARY)) return false
  return a.some((genre) => b.includes(genre))
}

/** On the cast, a
 * Candidate with no IMDb genre in common with the seeds gives weak at most
 * (the Dono's decision of 2026-12-06, #535): Scorsese's music documentaries
 * said nothing to a light romance. `shares` is whether any seed shares one. */
export const genreStrength = (
  strength: Strength,
  predicate: string,
  shares: boolean,
): Strength =>
  shares || !GENRE_CAPPED_LINKS.has(predicate)
    ? strength
    : weaker(strength, 'weak')

/** How many MovieLens raters a film has, and how many gave it 4+ (its base
 * rate, `altas_movielens`, #519). */
export interface HighShare {
  readonly rated: number
  readonly high: number
}

/** Item-item neighbourhood review: of `base` people who gave 4+ to the seed
 * film, `both` also gave 4+ to the Candidate, whose own base rate is
 * `candidate` (#519).
 *
 * The Força reads the lift, the share both / base over the Candidate's
 * base rate: a film nearly everyone loves has a high share from any seed.
 * Strong with a base of 500+ and a lift of `lifts.strong`, moderate with
 * 100+ and `lifts.moderate`, weak with 30+ and `lifts.weak`; below that,
 * or without the Candidate's base rate, no Evidence. Never above
 * `ceiling`, the seed's strength. The lift is compared in integers. */
export const neighborStrength = (
  base: number,
  both: number,
  candidate: HighShare | null,
  lifts: NeighborLifts,
  ceiling: Strength,
): Strength | null => {
  if (candidate === null || both <= 0) return null
  const steps: ReadonlyArray<readonly [Strength, number, number]> = [
    ['strong', 500, lifts.strong],
    ['moderate', 100, lifts.moderate],
    ['weak', MIN_NEIGHBOR_BASE, lifts.weak],
  ]
  for (const [strength, minBase, lift] of steps) {
    // (both / base) / (high / rated) >= lift, in integers: the cuts
    // have two decimals at most.
    if (
      base >= minBase &&
      100 * both * candidate.rated >=
        Math.round(100 * lift) * base * candidate.high
    ) {
      return weaker(strength, ceiling)
    }
  }
  return null
}

/** The lift cuts of `[neighbors]` in `weights.toml` (#519). */
export interface NeighborLifts {
  readonly strong: number
  readonly moderate: number
  readonly weak: number
}

/** A MovieLens `tags.csv` review: strong with 10+ distinct users, moderate
 * with 3 to 9; fewer than 3 gives no Evidence. */
export const movielensTagStrength = (users: number): Strength | null =>
  users >= 10 ? 'strong' : users >= MOVIELENS_TAG_MIN_USERS ? 'moderate' : null

/** Below it, a MovieLens tag gives no Evidence (`movielensTagStrength`). */
export const MOVIELENS_TAG_MIN_USERS = 3

/** A Tag Genome review: moderate at most (relevance 0.8 or more), weak
 * from 0.6 to 0.8; below 0.6 no Evidence. It is a model's guess, so it is
 * worth less than a count of users. */
export const genomeStrength = (relevance: number): Strength | null =>
  relevance >= 0.8
    ? 'moderate'
    : relevance >= GENOME_MIN_RELEVANCE
      ? 'weak'
      : null

/** Below it, a Tag Genome relevance gives no Evidence (`genomeStrength`). */
export const GENOME_MIN_RELEVANCE = 0.6

/** A TMDB keyword that backs a tag or a Clima (#1404): weak, always. It
 * is a yes or no with no count of users nor relevance to grade it, so it
 * reads as the weakest tag line, the genome's from 0.6. */
export const tmdbKeywordStrength = (): Strength => 'weak'

/** A TMDB recommendation from a seed Nota (#1406): weak, always. The list
 * has no counts, so neither a base nor a lift grades it as the MovieLens
 * neighbourhood is (`neighborStrength`); the seed's own strength never
 * lifts it. */
export const tmdbRecommendationStrength = (): Strength => 'weak'

/** Genre metadata that answers a Clima [mood]: weak, because genre is too
 * broad (the same reason that caps it at weak on the taste path). */
export const moodGenreStrength = (): Strength => 'weak'

/** A Declarado that names a film, director, actor or subgenre is specific
 * and strong; a generic one is moderate. A review or tag the Pessoa wrote
 * is a specific Declarado. A Relato is one level below its Declarado. Both
 * drop one level after 2 years. */
export const statedStrength = (
  kind: 'stated' | 'report',
  specific: boolean,
  date: string,
  today: string,
): Strength => {
  let strength: Strength = specific ? 'strong' : 'moderate'
  if (kind === 'report') strength = weaken(strength)
  if (isOlderThan(date, STATED_YEARS, today)) strength = weaken(strength)
  return strength
}

/** A film on the Pessoa's watchlist (Letterboxd, Trakt, Simkl or TV Time):
 * she said she wants to see it, about the film itself, but only by putting
 * it on a list. Moderate, whatever its age (#280). */
export const watchlistStrength = (): Strength => 'moderate'

/** An Escolha de grupo's film as a neighbourhood seed (#415): she said a
 * group of 3 films is most like her, not that she liked this one. Weak,
 * like a pairwise answer's Nota. */
export const groupPickStrength = (): Strength => 'weak'

/** The IMDb rating as a film line: exact metadata, strong. The bonus size
 * comes from the rating itself, not from the strength. */
export const imdbRatingStrength = (): Strength => 'strong'

/** A film's IMDb votes, for a Clima of popularity, are exact metadata:
 * the bonus already grows with the votes. */
export const popularityStrength = (): Strength => 'strong'

/** A film's year, for the slider Novo ↔ Clássico, is exact metadata. */
export const eraStrength = (): Strength => 'strong'

/** A Wikidata award or nomination is exact metadata. */
export const awardStrength = (): Strength => 'strong'

/** The critics' score OMDb gives (Rotten Tomatoes, Metacritic) is the
 * aggregator's own number: exact metadata. The bonus size comes from the
 * score, not from the strength. */
export const criticsStrength = (): Strength => 'strong'

/** A film Trocado in recent Sessions (#522): what the Sessions recorded,
 * exact. The penalty's size comes from how many Sessions, not from the
 * strength. */
export const recentSwapStrength = (): Strength => 'strong'

/** A film older than the group's era (#536): the Catálogo's year against
 * the Presentes' own, exact. The penalty is fixed, not from the strength. */
export const groupEraStrength = (): Strength => 'strong'

/** The "parecido com X" line of a similar request: the project's reading
 * of tags and neighbours, weak. Not a Fact, and adds to nothing. */
export const similarStrength = (): Strength => 'weak'

/** Metadata that answers the request (duration, rating, language, trigger):
 * always strong. */
export const requestMetadataStrength = (): Strength => 'strong'

/** A Palpite [guess], a Motivo with no Fact: always weak. */
export const guessStrength = (): Strength => 'weak'

interface Day {
  readonly year: number
  readonly month: number
  readonly day: number
}

const isLeap = (year: number): boolean =>
  year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)

const daysIn = (year: number, month: number): number =>
  month === 2
    ? isLeap(year)
      ? 29
      : 28
    : [4, 6, 9, 11].includes(month)
      ? 30
      : 31

/** Python's `date.fromisoformat` on the `YYYY-MM-DD` the engine stores; a
 * string that is not a date is Python's ValueError. */
const parseDay = (text: string): Day => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text)
  const [year, month, day] = (match?.slice(1) ?? []).map(Number)
  if (
    year === undefined ||
    month === undefined ||
    day === undefined ||
    year < 1 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > daysIn(year, month)
  ) {
    throw pythonError('ValueError', `Invalid isoformat string: '${text}'`)
  }
  return { year, month, day }
}

/** Whether `date` is more than `years` years before `today`. On 29 February,
 * the same day `years` back is the 28th when that year has no 29th. */
export const isOlderThan = (
  date: string,
  years: number,
  today: string,
): boolean => {
  const day = parseDay(date)
  const now = parseDay(today)
  const year = now.year - years
  if (year < 1 || year > 9999) {
    throw pythonError('ValueError', `year ${year} is out of range`)
  }
  const limit: Day = {
    year,
    month: now.month,
    day: Math.min(now.day, daysIn(year, now.month)),
  }
  return (
    day.year < limit.year ||
    (day.year === limit.year &&
      (day.month < limit.month ||
        (day.month === limit.month && day.day < limit.day)))
  )
}

/** "indicado por X" (#506) says who put the film forward: a fact of the
 * Session, as exact as an award. It weighs nothing on the order. */
export const nominationStrength = (): Strength => 'strong'

/** "na lista da Casa (Iara pôs)" (#502) says a member put the film there:
 * a fact of the Casa, as exact as an award. */
export const householdListStrength = (): Strength => 'strong'

/** What her own Notas say of an elo [link] (#3825): the titles she rated
 * with that person, series or collection, but the one she looks at. On the
 * scale of 0,5 to 5, as they are stored. */
export interface RatedLink {
  readonly link: ContentLink | 'tmdbCollection'
  /** "Rui Tavares". */
  readonly name: string
  readonly titles: 'film' | 'show' | 'both'
  readonly count: number
  readonly mean: number
  /** `mean` less the average of all her Notas. */
  readonly difference: number
  /** The title, "Cais (2010)", when it is the only one. */
  readonly only: string | null
}

/** What the picture of a reason shows (#4527), by id: the person it goes
 * through, the titles she rated behind it, her highest Notas first, or that
 * it comes from people of similar taste. A person's titles take the place of
 * a face TMDB does not have. */
export type PictureOf =
  | {
      readonly kind: 'person'
      readonly person: string
      readonly titles: ReadonlyArray<string>
    }
  | { readonly kind: 'titles'; readonly titles: ReadonlyArray<string> }
  | { readonly kind: 'people' }

// Evidência [Evidence]: the use of a Fato as a Motivo, with a Força and a Tipo (`evidencia/__init__.py`).
//
// The strength comes only from the ruler (`ruler.ts`). The recommendation signals make Evidence with a `base` (a
// signed weight: positive for the film, negative against); its contribution to the order is `base` times the
// strength's multiplier in `weights.toml`.

export interface Evidence {
  /** `null`: a film line (duration, rating...), about no Presente. */
  readonly person: string | null
  readonly filmId: string
  readonly text: string
  /** `null` only on a guess. */
  readonly source: string | null
  readonly date: string | null
  readonly strength: Strength
  readonly kind: Kind
  readonly factId: string | null
  readonly base: number
  /** A Já visto [seen]: outside the diminishing return, always counts whole;
   * its signal gives it a base of 0 (#996). */
  readonly seen: boolean
  /** `false`: only moves the order; a film with only this is still "só
   * palpites". */
  readonly countsAsFact: boolean
  /** `false`: a pull with no line, such as a Tag do modelo's (#390); it
   * moves the order and never shows. */
  readonly shown: boolean
  /** The elo [link] it goes through, the entity and the predicate
   * ("cast:Q123"): the content path's Evidence; null for the rest. Only
   * the strongest Evidence through an elo counts whole (#1535). */
  readonly link: string | null
  /** Her Notas on that elo's titles; null with none of them. */
  readonly rated: RatedLink | null
  /** Null when it is about neither a person nor a title she rated. */
  readonly picture: PictureOf | null
}

type Defaulted =
  | 'seen'
  | 'countsAsFact'
  | 'shown'
  | 'link'
  | 'rated'
  | 'picture'

/** An Evidence; `seen` is false, `countsAsFact` and `shown` true, `link`,
 * `rated` and `picture` null unless given. */
export const makeEvidence = (
  fields: Omit<Evidence, Defaulted> & Partial<Pick<Evidence, Defaulted>>,
): Evidence => ({
  seen: false,
  countsAsFact: true,
  shown: true,
  link: null,
  rated: null,
  picture: null,
  ...fields,
})

/** What an Evidence adds to the order: `base` times the multiplier of its
 * strength, or of `guess` for a guess. */
export const contribution = (
  evidence: Pick<Evidence, 'base' | 'kind' | 'strength'>,
  weights: Pick<Weights, 'strength'>,
): number =>
  evidence.base *
  weights.strength.multiplier[
    evidence.kind === 'guess' ? 'guess' : evidence.strength
  ]

/** An Evidence as the result prints it. */
export interface EvidenceJson {
  readonly person: string | null
  readonly text: string
  readonly source: string | null
  readonly date: string | null
  readonly strength: Strength
  readonly kind: Kind
  readonly factId: string | null
  /** Rounded to 4 places. */
  readonly contribution: number
}

export const evidenceToJson = (
  evidence: Evidence,
  weights: Pick<Weights, 'strength'>,
): EvidenceJson => ({
  person: evidence.person,
  text: evidence.text,
  source: evidence.source,
  date: evidence.date,
  strength: evidence.strength,
  kind: evidence.kind,
  factId: evidence.factId,
  contribution: pyRound(contribution(evidence, weights), 4),
})

/** The line of a Presente with no Fact about the film: a guess, the
 * ruler's strength, adds 0. */
export const withoutFact = (person: string, filmId: string): Evidence =>
  makeEvidence({
    person,
    filmId,
    text: 'sem fato',
    source: null,
    date: null,
    strength: guessStrength(),
    kind: 'guess',
    factId: null,
    base: 0,
  })

/** The film line of a Restrição the film passed: metadata that answers the
 * request (duration, language, rating, trigger), the ruler's strength,
 * adds 0. */
export const requestLine = (
  filmId: string,
  text: string,
  source: string,
  date: string | null,
  factId: string,
): Evidence =>
  makeEvidence({
    person: null,
    filmId,
    text,
    source,
    date,
    strength: requestMetadataStrength(),
    kind: 'metadata',
    factId,
    base: 0,
  })
