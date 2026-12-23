// The compact statistics returned by /api/pessoal/estatisticas.
import { plural } from './personal-words.ts'
import { meanStarsLabel } from './stars.ts'
import { STATS, dayName, monthName, rankingTitles } from './stats-words.ts'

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
export const chosenTitle = (choice: ChosenFilm) => choice.title ?? choice.film
export const chosenLine = (choices: readonly ChosenFilm[]) =>
  choices.map(chosenTitle).join(' · ')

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
    }
)

export type ReviewTarget = { year: number } & (
  | { person: string }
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
    !Array.isArray(stats.chosen)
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
    mostWatched?: { title: string | null; episodes: number }[]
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

const count = (n: number) => n.toLocaleString('pt-BR')

export function totalHours(stats: PersonalStats) {
  const hours = Math.round((stats.totals.minutes + stats.shows.minutes) / 60)
  return `${count(hours)} ${STATS.all.hours(hours)}`
}

export function statsTiles({ totals }: Pick<PersonalStats, 'totals'>) {
  const values = { ...totals, hours: Math.round(totals.minutes / 60) }
  return (['films', 'hours', 'directors', 'countries'] as const).map(
    (key) => `${count(values[key])} ${STATS.tiles[key](values[key])}`,
  )
}

export const withoutDuration = STATS.withoutDuration

/** The Vezes of her films; nothing without a film. */
export const viewingsLine = ({ totals }: Pick<PersonalStats, 'totals'>) =>
  totals.films > 0 ? STATS.viewings(totals.films, totals.viewings) : ''

export function ratingsLead({ ratings }: Pick<PersonalStats, 'ratings'>) {
  return ratings.mean === null
    ? STATS.ratings.none(ratings.showRatings)
    : STATS.ratings.lead(ratings.count, ratings.mean, ratings.showRatings)
}

/** The calendar's lines: the streak, the busy days, first times and Reprises, and a year's releases. */
export function calendarLines({
  calendar,
  year,
}: Pick<PersonalStats, 'calendar' | 'year'>) {
  const { streak } = calendar
  const years =
    streak !== null && streak.start.slice(0, 4) !== streak.end.slice(0, 4)
  return [
    streak &&
      (streak.start === streak.end
        ? `A maior sequência de semanas com filme: 1 semana (${dayName(streak.start, true)}).`
        : `A maior sequência de semanas com filme: ${plural(streak.weeks, 'semana', 'semanas')}, de ${dayName(streak.start, years)} a ${dayName(streak.end, years)}${years ? '' : ` de ${streak.end.slice(0, 4)}`}.`),
    calendar.busyDays > 0 &&
      plural(
        calendar.busyDays,
        'dia com 2 ou mais filmes',
        'dias com 2 ou mais filmes',
      ),
    (calendar.first > 0 || calendar.repeats > 0) &&
      `${plural(calendar.first, 'primeira vez', 'primeiras vezes')} · ${plural(calendar.repeats, 'Reprise', 'Reprises')}`,
    calendar.released &&
      year !== null &&
      `${plural(calendar.released.inYear, `lançado em ${year}`, `lançados em ${year}`)} · ${plural(calendar.released.earlier, 'lançado antes', 'lançados antes')}`,
  ].filter((line): line is string => typeof line === 'string')
}

/** A bar's label: "mar." for a month, the year itself for a year. */
export const barLabel = (key: string) =>
  key.length === 7 ? monthName(key) : key

/** A ranking's or a decade's line: "12 filmes · média 3,8 de 5 estrelas". */
export const rankDetails = (item: { films: number; mean: number | null }) =>
  [
    plural(item.films, 'filme', 'filmes'),
    item.mean !== null && `média ${meanStarsLabel(item.mean)}`,
  ]
    .filter(Boolean)
    .join(' · ')

/** Her Séries de TV in the period, in one line; empty without an episode. */
export function showsLine({ shows }: Pick<PersonalStats, 'shows'>) {
  if (shows.episodes === 0 && shows.shows === 0) return ''
  const hours = Math.round(shows.minutes / 60)
  return [
    plural(shows.shows, 'série', 'séries'),
    plural(shows.episodes, 'episódio', 'episódios'),
    plural(hours, 'hora', 'horas'),
    shows.finished > 0 && plural(shows.finished, 'terminada', 'terminadas'),
  ]
    .filter(Boolean)
    .join(' · ')
}

// The compact screen keeps its own order across ranking sections.
const rankingOrder = [
  'genres',
  'countries',
  'directors',
  'cast',
  'languages',
  'tags',
  'moods',
  'writers',
  'cinematographers',
  'producers',
  'composers',
  'studios',
] as const
export const RANKINGS = rankingOrder.map((key) => ({
  key,
  title: rankingTitles[key],
}))
