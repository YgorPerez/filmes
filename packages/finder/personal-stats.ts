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

export type PersonalStats = {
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
    languages: PersonalRank[]
    directors: PersonalRank[]
    cast: PersonalRank[]
    /** Her films' tags: the site's "Temas". */
    themes: PersonalRank[]
    /** The Climas. */
    moods: PersonalRank[]
  }
  shows: { shows: number; episodes: number; minutes: number; finished: number }
  /** The site's Progresso, in short. */
  progress: {
    lists: PersonalProgressGroup
    awards: PersonalProgressGroup
    series: PersonalProgressGroup
    filmLists: PersonalProgressGroup
    /** Null when no film was ever on her watchlist. */
    watchlist: { current: number; listed: number; seen: number } | null
  }
}

/** A row of the Progresso: a list and how many of its films she saw. */
export type PersonalProgressRow = {
  label: string
  seen: number
  total: number
  /** What follows "n de N": "completa", "falta X", "de Ana". */
  note: string | null
}

/** A group of the Progresso: its first rows with a film seen, and how many more the site shows. */
export type PersonalProgressGroup = {
  rows: PersonalProgressRow[]
  more: number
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
    !stats.shows ||
    !stats.progress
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
  if (shows.episodes === 0) return ''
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
  { key: 'languages', title: 'Idiomas' },
  { key: 'directors', title: 'Diretores' },
  { key: 'cast', title: 'Elenco' },
  { key: 'themes', title: 'Temas' },
  { key: 'moods', title: 'Climas' },
] as const

/** The Progresso's words, the site's (`STATS.progress` in the frontend's film-declared.ts): the server names the rows
 * with them, the phone the groups. */
export const PROGRESS = {
  /** A curated list's label is a line of the film ("na Criterion Collection"); here it names the list. */
  listName: (label: string) => {
    const name = label.replace(/^n[ao]s? /, '')
    return name.charAt(0).toUpperCase() + name.slice(1)
  },
  topRated: (n: number) => `As ${count(n)} maiores notas do IMDb`,
  complete: 'completa',
  missing: (title: string, year: number | null) =>
    `falta ${title}${year === null ? '' : ` (${year})`}`,
  /** A followed Pessoa's Lista. */
  by: (name: string) => `de ${name}`,
  groups: [
    { key: 'lists', title: 'Listas' },
    { key: 'awards', title: 'Ganhadores' },
    { key: 'series', title: 'Séries de filmes' },
    { key: 'filmLists', title: 'Listas no Finder' },
  ],
} as const

/** "Saga Y · 2 de 3 · falta Z (1999)". */
export const progressRow = (row: PersonalProgressRow) =>
  [row.label, `${count(row.seen)} de ${count(row.total)}`, row.note]
    .filter(Boolean)
    .join(' · ')

const filmsText = (n: number) => plural(n, 'filme', 'filmes')

/** The Progresso's groups with a film seen, then the watchlist, each with its lines. */
export function progressGroups({
  progress,
  year,
}: Pick<PersonalStats, 'progress' | 'year'>) {
  const groups = PROGRESS.groups.flatMap(({ key, title }) => {
    const { rows, more } = progress[key]
    if (rows.length === 0) return []
    const lines = rows.map(progressRow)
    if (more > 0) lines.push(`E mais ${count(more)} no site.`)
    return [{ title, lines }]
  })
  const { watchlist } = progress
  if (watchlist === null) return groups
  const seen = `${count(watchlist.seen)} ${watchlist.seen === 1 ? 'foi visto' : 'foram vistos'}`
  return [
    ...groups,
    {
      title: 'Watchlist',
      lines: [
        `${filmsText(watchlist.current)} na lista agora. Dos ${filmsText(watchlist.listed)} que já estiveram nela, ${seen}${year === null ? '' : ` em ${year}`}.`,
      ],
    },
  ]
}
