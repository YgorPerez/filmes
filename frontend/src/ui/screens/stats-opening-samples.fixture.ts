import type { StatsKind } from '@filmes/finder/stats-kind'
import type {
  StatsFace,
  StatsFaces,
  StatsOpening,
} from '@filmes/finder/stats-reads'
import farol from '../fixture-posters/tt9000101.svg?url'
import milagres from '../fixture-posters/tt9000601.svg?url'

// What opens the Estatísticas in the stories (#3193): a Pessoa with hundreds of titles, and one with three. The titles
// behind each value are made up, as many as the page draws in a row.

const NAMES = [
  'O Farol de Areia',
  'Maré Baixa',
  'Cidade de Vidro',
  'Vila Serena',
  'Lanterna do Vale',
  'A Casa Sem Porta',
  'O Último Inverno de Benedita',
  'Fronteira',
  'Ponte Aérea',
  'Doze Milagres',
  'Quarto 9',
  'Sal',
  'Os Que Ficam',
]

const POSTERS = [farol, milagres, null]

/** `rating` is the Nota of all of them, for a bar of the Notas; null for
 * titles not seen. */
export const behind = (
  total: number,
  seed: number,
  rating?: number | null,
) => ({
  total,
  late: false,
  titles: NAMES.slice(0, Math.min(total, 12)).map((_, i) => {
    const n = (i * 5 + seed) % NAMES.length
    return {
      id: `tt9${String(seed * 100 + n).padStart(6, '0')}`,
      kind: n % 4 === 3 ? ('show' as const) : ('film' as const),
      title: NAMES[n] ?? null,
      year: 2010 + n,
      rating:
        rating === undefined ? (i > 9 ? null : 10 - Math.floor(i / 3)) : rating,
      day:
        rating === null ? null : `2025-11-${String(28 - i).padStart(2, '0')}`,
      poster: POSTERS[(i + seed) % POSTERS.length] ?? null,
      imdb: 6 + (n % 4) * 0.7,
      times: 24 - i * 2,
    }
  }),
})

const bar = (key: string, titles: number, times = titles, episodes = 0) => ({
  key,
  titles,
  viewings: times,
  episodes,
})

const months = (counts: readonly number[]) =>
  counts.map((n, i) =>
    bar(`month:${String(i + 1).padStart(2, '0')}`, n, n + 2, n * 3),
  )

const face = (
  key: string,
  label: string,
  titles: number,
  mean: number | null,
) => ({
  key,
  label,
  titles,
  rated: titles,
  mean,
  progress: null,
  photo: null,
})

const ring = (
  key: string,
  label: string,
  titles: number,
  total: number,
  over: Partial<NonNullable<StatsFace['progress']>> = {},
): StatsFace => ({
  ...face(key, label, titles, null),
  progress: {
    kind: key.split('/')[0] as 'lists',
    total,
    by: null,
    current: null,
    ...over,
  },
})

const listOf = (entries: readonly StatsFace[]): StatsFaces => ({
  total: entries.length,
  entries,
  kinds: [...new Set(entries.flatMap(({ progress }) => progress?.kind ?? []))],
  late: false,
})

const DIRECTORS = listOf([
  face('directors/Q1', 'Christopher Nolan', 9, 8.6),
  face('directors/Q2', 'Agnès Varda', 7, 8.2),
  face('directors/Q3', 'Alejandro González Iñárritu', 5, 7.4),
  face('directors/Q4', 'Bong Joon-ho', 5, 9),
  face('directors/Q5', 'Kleber Mendonça Filho', 4, null),
  face('directors/Q6', 'Hayao Miyazaki', 4, 9.4),
  face('directors/Q7', 'Anna Muylaert', 3, 8),
])

const GENRES = listOf([
  face('genres/Drama', 'Drama', 104, 7.9),
  face('genres/Comedy', 'Comédia', 61, 7.2),
  face('genres/Sci-Fi', 'Ficção científica', 38, 8.1),
  face('genres/Romance', 'Romance', 30, 7),
  face('genres/Horror', 'Terror', 12, 6.4),
  face('genres/War', 'Guerra', 3, 8),
])

const PROGRESS = [
  ring('series/Q10', 'trilogia Antes do Amanhecer', 2, 3),
  ring('lists/top-rated', '', 32, 250),
  ring('awards/Q12', 'Oscar de melhor filme', 9, 98),
  ring('lists/Q11', 'na Criterion Collection', 41, 1654),
  ring('awards/Q13', 'Palma de Ouro', 2, 83),
  ring('series/Q14', 'Toy Story', 4, 4),
]

const HERS = [
  ring('filmLists/a', 'Para ver com a Iara', 3, 8, { kind: 'filmLists' }),
  ring('filmLists/b', 'Os melhores de 2024', 5, 20, {
    kind: 'filmLists',
    by: 'Quim',
  }),
  ring('filmLists/watchlist', '', 12, 60, { kind: 'filmLists', current: 48 }),
]

/** The titles behind every value it has, so a story reads nothing. The site's page and the app's both take it. */
const withTitles = <const V extends StatsOpening['values']>(
  values: V,
  lists: StatsOpening['lists'],
) => {
  const entries = Object.values(lists).flatMap((list) => list.entries)
  const all = [
    { key: 'total', titles: values.titles },
    ...values.numbers,
    ...values.months,
    ...values.years,
    ...values.weekdays,
    ...values.days,
    ...values.ratings.bars,
    ...values.decades,
    ...values.crowd.bars,
    ...entries.flatMap(({ key, titles, progress }) =>
      progress === null
        ? [{ key, titles }]
        : [
            { key: `${key}/seen`, titles },
            { key: `${key}/left`, titles: progress.total - titles },
          ],
    ),
  ]
  return {
    values,
    lists,
    titles: Object.fromEntries(
      all.map(({ key, titles }, i) => [
        key,
        behind(
          titles,
          i,
          key.startsWith('rating:')
            ? Number(key.slice(7))
            : key.endsWith('/left')
              ? null
              : undefined,
        ),
      ]),
    ),
  }
}

const SEEN = [6, 9, 5, 13, 10, 8, 16, 12, 7, 18, 21, 14]

/** A month with `seen` titles, some of them Séries. */
const trendMonth = (kind: StatsKind, month: string, seen: number) => {
  const shows = kind === 'films' ? 0 : seen % 3
  const films = kind === 'shows' ? 0 : seen - (seen % 3)
  return { month, films, shows, episodes: shows * 7 }
}

const trendYear = (kind: StatsKind, year: number, seen = SEEN) =>
  seen.map((n, i) =>
    trendMonth(kind, `${year}-${String(i + 1).padStart(2, '0')}`, n),
  )

/** Each month of the year, or from 2017 to November 2026; 2019 is empty, as
 * its bar. */
const trend = (kind: StatsKind, year: number | null) =>
  year === null
    ? [2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026]
        .flatMap((y) =>
          trendYear(kind, y, y === 2019 ? SEEN.map(() => 0) : SEEN),
        )
        .slice(0, -1)
    : trendYear(kind, year)

const RATED = [1, 0, 2, 4, 9, 14, 31, 52, 40, 24]

/** `open` is her Perfil, without her own Listas. */
export const MANY_TITLES = (
  kind: StatsKind,
  year: number | null,
  open = false,
) =>
  withTitles(
    {
      minutes: 36_720,
      withoutDuration: 2,
      titles: 211,
      viewings: 240,
      undated: 12,
      undatedEpisodes: kind === 'films' ? 0 : 5,
      fewestRated: 3,
      numbers: [
        ...(kind === 'shows'
          ? []
          : [{ key: 'films', value: 187, titles: 187 } as const]),
        ...(kind === 'films'
          ? []
          : [{ key: 'shows', value: 24, titles: 24 } as const]),
        ...(kind === 'films'
          ? []
          : [{ key: 'episodes', value: 1260, titles: 24 } as const]),
        { key: 'directors', value: 96, titles: 180 },
        { key: 'countries', value: 18, titles: 211 },
        { key: 'streak', value: 14, titles: 38 },
        { key: 'busy', value: 31, titles: 70 },
        ...(kind === 'films'
          ? []
          : [
              { key: 'started', value: 11, titles: 11 } as const,
              { key: 'finished', value: 9, titles: 9 } as const,
            ]),
        { key: 'first', value: 200, titles: 187 },
        { key: 'repeats', value: 40, titles: 22 },
        { key: 'above', value: 98, titles: 98 },
        { key: 'below', value: 61, titles: 61 },
        ...(kind === 'shows'
          ? []
          : [{ key: 'mostFilms', value: 22, titles: 22 } as const]),
        ...(kind === 'films'
          ? []
          : [{ key: 'mostShows', value: 24, titles: 24 } as const]),
      ],
      months: months(SEEN),
      years:
        year === null
          ? [2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026].map(
              (y, i) =>
                bar(
                  `year:${y}`,
                  [9, 12, 0, 40, 22, 18, 25, 31, 38, 16][i] ?? 0,
                ),
            )
          : [],
      weekdays: [12, 9, 14, 11, 48, 70, 52].map((n, i) =>
        bar(`weekday:${i + 1}`, n),
      ),
      days:
        year === null
          ? []
          : [2, 5, 8, 9, 15, 16, 21, 22, 23, 29].map((day, i) =>
              bar(
                `day:${year}-11-${String(day).padStart(2, '0')}`,
                i === 5 ? 4 : 1 + (i % 3),
              ),
            ),
      trend: trend(kind, year),
      streak: { weeks: 14, start: '2025-08-04', end: '2025-11-09' },
      ratings: {
        count: 177,
        mean: 7.7,
        bars: RATED.map((n, i) => bar(`rating:${i + 1}`, n)),
      },
      decades: [2, 0, 5, 9, 18, 34, 71, 62].map((n, i) => ({
        ...bar(`decade:${1950 + i * 10}`, n),
        rated: n,
        mean: n === 0 ? null : 6.5 + (i % 3),
      })),
      crowd: {
        count: 170,
        mean: 0.6,
        shareAbove: 0.58,
        bars: [3, 7, 14, 28, 41, 38, 22, 12, 5].map((n, i) =>
          bar(`crowd:${i - 4}`, n),
        ),
      },
      lists: [
        'directors',
        'cast',
        'writers',
        'studios',
        'genres',
        'themes',
        'countries',
      ],
      periods: [2017, 2018, 2020, 2021, 2022, 2023, 2024, 2025, 2026],
    },
    {
      directors: DIRECTORS,
      genres: GENRES,
      progress: listOf(open ? PROGRESS : [...PROGRESS, ...HERS]),
    },
  )

export const FEW_TITLES = withTitles(
  {
    minutes: 210,
    withoutDuration: 0,
    titles: 2,
    viewings: 2,
    undated: 0,
    undatedEpisodes: 0,
    fewestRated: 3,
    numbers: [
      { key: 'films', value: 2, titles: 2 },
      { key: 'directors', value: 1, titles: 2 },
      { key: 'countries', value: 1, titles: 2 },
      { key: 'streak', value: 1, titles: 2 },
      { key: 'busy', value: 1, titles: 2 },
      { key: 'first', value: 2, titles: 2 },
    ],
    months: Array.from({ length: 12 }, (_, i) =>
      bar(`month:${String(i + 1).padStart(2, '0')}`, i === 2 ? 2 : 0),
    ),
    years: [bar('year:2026', 2)],
    weekdays: Array.from({ length: 7 }, (_, i) =>
      bar(`weekday:${i + 1}`, i === 5 ? 2 : 0),
    ),
    days: [],
    trend: [{ month: '2026-03', films: 2, shows: 0, episodes: 0 }],
    streak: { weeks: 1, start: '2026-03-07', end: '2026-03-07' },
    ratings: {
      count: 1,
      mean: 8,
      bars: Array.from({ length: 10 }, (_, i) =>
        bar(`rating:${i + 1}`, i === 7 ? 1 : 0),
      ),
    },
    decades: [{ ...bar('decade:2010', 2), rated: 1, mean: 8 }],
    crowd: {
      count: 1,
      mean: 0.4,
      shareAbove: 1,
      bars: Array.from({ length: 9 }, (_, i) =>
        bar(`crowd:${i - 4}`, i === 4 ? 1 : 0),
      ),
    },
    lists: [
      'directors',
      'cast',
      'writers',
      'studios',
      'genres',
      'themes',
      'countries',
    ],
    periods: [2026],
  },
  {
    directors: listOf([face('directors/Q1', 'Helena Prado', 2, 8)]),
    genres: listOf([
      face('genres/Drama', 'Drama', 2, 8),
      face('genres/Romance', 'Romance', 1, null),
    ]),
    progress: listOf([
      ring('lists/top-rated', '', 1, 250),
      ring('filmLists/watchlist', '', 0, 4, { kind: 'filmLists', current: 4 }),
    ]),
  },
)

/** A kind with nothing in the year; the years of the others stay. */
export const NO_TITLES = withTitles(
  {
    ...MANY_TITLES('all', 2025).values,
    minutes: 0,
    withoutDuration: 0,
    titles: 0,
    viewings: 0,
    undated: 0,
    undatedEpisodes: 0,
    fewestRated: 3,
    numbers: [],
    months: [],
    trend: [],
    weekdays: [],
    days: [],
    streak: null,
    ratings: { count: 0, mean: null, bars: [] },
    decades: [],
    crowd: { count: 0, mean: null, shareAbove: null, bars: [] },
    lists: [],
  },
  { progress: listOf([]) },
)
