// The Estatísticas of the Entrada pessoal (#2113, map #2090): what `/api/pessoal/estatisticas` answers, a compact
// part of the web's `/estatisticas`, and its wording, the site's (`STATS` in the frontend's film-declared.ts).

import { MONTHS, plural } from './personal-words.ts'

/** An item of a ranking, most watched first. */
export type PersonalRank = {
  label: string
  films: number
  /** Her mean Nota of its films, 1 to 10; null when she rated none. */
  mean: number | null
}

type Counts = readonly { name: string; count: number }[]
export type PersonalStats = {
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
    chosen: string[]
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
    /** Each film once, each Reprise again. */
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
/** A mean to one place: "7,5". */
const mean = (value: number) =>
  (Math.round(value * 10) / 10).toLocaleString('pt-BR')

/** "jan.", as the web's calendar abbreviates a month. */
const SHORT_MONTHS = MONTHS.map((month) => `${month.slice(0, 3)}.`)

/** "10 jan" or "10 jan 2024", as the web's calendar says a day. */
const dayName = (date: string, withYear: boolean) =>
  `${Number(date.slice(8, 10))} ${(SHORT_MONTHS[Number(date.slice(5, 7)) - 1] ?? '').replace('.', '')}${withYear ? ` ${date.slice(0, 4)}` : ''}`

export function totalHours(stats: PersonalStats) {
  return plural(
    Math.round((stats.totals.minutes + stats.shows.minutes) / 60),
    'hora no total',
    'horas no total',
  )
}

/** The heading tiles: films, hours, directors and countries. */
export function statsTiles({ totals }: Pick<PersonalStats, 'totals'>) {
  const hours = Math.round(totals.minutes / 60)
  return [
    plural(totals.films, 'filme', 'filmes'),
    plural(hours, 'hora', 'horas'),
    plural(totals.directors, 'diretor', 'diretores'),
    plural(totals.countries, 'país', 'países'),
  ]
}

/** Under the tiles, when some film has no runtime. */
export const withoutDuration = (n: number) =>
  n === 1
    ? '1 filme sem duração conhecida ficou fora das horas.'
    : `${count(n)} filmes sem duração conhecida ficaram fora das horas.`

/** "12 Notas de filmes, média 7,5 de 10.", the Séries de TV apart. */
export function ratingsLead({ ratings }: Pick<PersonalStats, 'ratings'>) {
  const n = ratings.showRatings
  const apart =
    n === 0
      ? ''
      : n === 1
        ? ' A Nota de 1 série fica fora desta conta.'
        : ` As Notas de ${count(n)} séries ficam fora desta conta.`
  return ratings.mean === null
    ? `Nenhuma Nota nos filmes vistos.${apart}`
    : `${plural(ratings.count, 'Nota de filme', 'Notas de filmes')}, média ${mean(ratings.mean)} de 10.${apart}`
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
  key.length === 7 ? (SHORT_MONTHS[Number(key.slice(5, 7)) - 1] ?? key) : key

/** A ranking's or a decade's line: "12 filmes · média 7,5". */
export const rankDetails = (item: { films: number; mean: number | null }) =>
  [
    plural(item.films, 'filme', 'filmes'),
    item.mean !== null && `média ${mean(item.mean)}`,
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

/** The rankings the phone shows, in the web's order and words. */
export const RANKINGS = [
  { key: 'genres', title: 'Gêneros' },
  { key: 'countries', title: 'Países' },
  { key: 'directors', title: 'Diretores' },
  { key: 'cast', title: 'Elenco' },
  { key: 'languages', title: 'Idiomas' },
  { key: 'tags', title: 'Temas' },
  { key: 'moods', title: 'Climas' },
  { key: 'writers', title: 'Roteiro' },
  { key: 'cinematographers', title: 'Fotografia' },
  { key: 'producers', title: 'Produção' },
  { key: 'composers', title: 'Música' },
  { key: 'studios', title: 'Estúdios' },
] as const
