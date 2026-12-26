// The compact statistics returned by /api/pessoal/estatisticas.
import type { StatsKind } from './stats-kind.ts'
import type { CompareValues } from './stats-compare.ts'
import type { GroupValues } from './stats-group.ts'
import type { ReviewValues } from './stats-review.ts'

/** An item of a ranking, most watched first. */
export type PersonalRank = {
  label: string
  films: number
  /** Her mean Nota of its films, 1 to 10; null when she rated none. */
  mean: number | null
}

export type ChosenFilm = {
  film: string
  title: string | null
  date: string
  session: string
}

type ReviewFilm = {
  title: string | null
  rating: number | null
  /** The cover, sent with the year's highest Notas. */
  poster?: string | null
}
export type PersonalReview = {
  year: number
  name: string
} & (
  | { soon: true }
  | {
      sharePath?: string
      totals: {
        films: number
        minutes: number
        viewings: number
        withoutDuration: number
      }
      shows: { shows: number; episodes: number; minutes: number }
      first: ReviewFilm | null
      last: ReviewFilm | null
      top: readonly ReviewFilm[]
      sessions: number
      favouriteChoice: ChosenFilm | null
      /** The year's own story, for its parts (#3196). */
      values: ReviewValues
      /** What `values` tells (#3323); of the films from a server older than
       * it, or to an app that names no kind. */
      kind?: StatsKind
    }
)

export type HouseholdStats = {
  household: string
  name: string
  years: number[]
  year: number | null
  sessions: number
  withFeedback: number
  chosen: ChosenFilm[]
  /** What its parts say (#3196). */
  values: GroupValues
}
export type HouseholdReview = {
  year: number
  name: string
} & (
  | { soon: true }
  | {
      sessions: number
      withFeedback: number
      chosen: ChosenFilm[]
      mostLiked: ChosenFilm | null
      mostDivided: ChosenFilm | null
      sharePath: string
      values: GroupValues
      /** The years on offer (#3325); absent from a server older than it. */
      years?: readonly number[]
    }
)

export type ReviewTarget = { year: number } & (
  | { person: string; /** Of the story (#3323). */ kind?: StatsKind }
  | { household: string }
)
export type Review = PersonalReview | HouseholdReview
export function reviewOf(value: unknown, target: ReviewTarget): Review {
  const review = value as Review
  if (
    !review ||
    review.year !== target.year ||
    typeof review.name !== 'string' ||
    ('soon' in review
      ? review.soon !== true
      : typeof review.sessions !== 'number' ||
        !review.values ||
        ('person' in target
          ? !('totals' in review && review.shows && Array.isArray(review.top))
          : !('chosen' in review && Array.isArray(review.chosen))))
  )
    throw new Error('Invalid year in review')
  return review
}
export function householdStatsOf(
  value: unknown,
  household: string,
  year: number | null,
): HouseholdStats {
  const stats = value as HouseholdStats
  if (
    !stats ||
    stats.household !== household ||
    stats.year !== year ||
    !Array.isArray(stats.years) ||
    !Array.isArray(stats.chosen) ||
    !stats.values
  )
    throw new Error('Invalid household stats')
  return stats
}

type Counts = readonly { name: string; count: number }[]
export type PersonalStats = {
  households?: { household: string; name: string }[]
  reviewYears?: number[]
  name?: string
  people?: { slug: string; name: string }[]
  selected?: string[]
  others?: PersonalStats[]
  comparison?: {
    bothSeen: number
    shared: number
    agreement: number | null
    minShared: number
  }
  /** Of several: them side by side, and the Sessões they shared (#3196). */
  together?: { group: GroupValues; compare: CompareValues }
  group?: {
    sessions: number
    withFeedback: number
    versionsPerSession: number
    chosen: ChosenFilm[]
    moods: Counts
    constraints: Counts
    mostSwapped: Counts
    pickedBy: Counts
    bets: { name: string; successes: number; failures: number }[]
    satisfaction: {
      session: string
      date: string
      people: { name: string; satisfaction: number | null }[]
    }[]
  }
  /** The year asked; null for all time ("Sempre"). */
  year: number | null
  /** Every year with a film or an episode of hers, the oldest first: the tabs. */
  years: number[]
  totals: {
    films: number
    /** Every viewing of those films. */
    viewings: number
    /** Over the viewings. */
    minutes: number
    withoutDuration: number
    directors: number
    countries: number
  }
  ratings: {
    count: number
    mean: number | null
    /** How many Notas of 1 to 10, ten counts; none without Notas. */
    buckets: number[]
    /** Her Notas of Séries de TV, outside this count. */
    showRatings: number
  }
  calendar: {
    streak: { weeks: number; start: string; end: string } | null
    busyDays: number
    first: number
    repeats: number
    /** A year's films released in it and before it; null all time. */
    released: { inYear: number; earlier: number } | null
    /** A year's months (`YYYY-MM`), or all time's years (`YYYY`). */
    bars: { key: string; viewings: number }[]
  }
  decades: { decade: number; films: number; mean: number | null }[]
  rankings: {
    genres: PersonalRank[]
    countries: PersonalRank[]
    directors: PersonalRank[]
    cast: PersonalRank[]
    languages?: PersonalRank[]
    tags?: PersonalRank[]
    moods?: PersonalRank[]
    writers?: PersonalRank[]
    cinematographers?: PersonalRank[]
    producers?: PersonalRank[]
    composers?: PersonalRank[]
    studios?: PersonalRank[]
  }
  shows: {
    started?: number
    withoutDuration?: number
    mostWatched?: { id?: string; title: string | null; episodes: number }[]
    shows: number
    episodes: number
    minutes: number
    finished: number
  }
}

/** The answer of the stats read, or the throw of a broken one. */
export function statsOf(value: unknown): PersonalStats {
  const stats = value as PersonalStats
  if (
    !stats ||
    !Array.isArray(stats.years) ||
    typeof stats.totals?.films !== 'number' ||
    !Array.isArray(stats.calendar?.bars) ||
    !stats.rankings ||
    !stats.shows
  )
    throw new Error('Invalid stats response')
  return stats
}
