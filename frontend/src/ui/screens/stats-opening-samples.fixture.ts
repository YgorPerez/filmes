import type { StatsKind } from '@filmes/finder/stats-page'
import type { StatsOpening, StatsPosters } from '#/platform/stats'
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

/** `rating` is the Nota of all of them, for a bar of the Notas. */
const behind = (
  total: number,
  seed: number,
  rating?: number,
): StatsPosters => ({
  total,
  late: false,
  titles: NAMES.slice(0, Math.min(total, 12)).map((_, i) => {
    const n = (i * 5 + seed) % NAMES.length
    return {
      id: `tt9${String(seed * 100 + n).padStart(6, '0')}`,
      kind: n % 4 === 3 ? 'show' : 'film',
      title: NAMES[n] ?? null,
      year: 2010 + n,
      rating: rating ?? (n % 5 === 4 ? null : 10 - (n % 4)),
      day: `2025-11-${String(28 - i).padStart(2, '0')}`,
      poster: POSTERS[(i + seed) % POSTERS.length] ?? null,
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

/** The titles behind every value it has, so a story reads nothing. */
const withTitles = (values: StatsOpening['values']): StatsOpening => {
  const all = [
    { key: 'total', titles: values.titles },
    ...values.numbers,
    ...values.months,
    ...values.years,
    ...values.weekdays,
    ...values.days,
    ...values.ratings.bars,
  ]
  return {
    values,
    titles: Object.fromEntries(
      all.map(({ key, titles }, i) => [
        key,
        behind(
          titles,
          i,
          key.startsWith('rating:') ? Number(key.slice(7)) : undefined,
        ),
      ]),
    ),
  }
}

const RATED = [1, 0, 2, 4, 9, 14, 31, 52, 40, 24]

export const MANY_TITLES = (kind: StatsKind, year: number | null) =>
  withTitles({
    minutes: 36_720,
    withoutDuration: 2,
    titles: 211,
    viewings: 240,
    undated: 12,
    numbers: [
      ...(kind === 'shows' ? [] : [{ key: 'films', value: 187, titles: 187 }]),
      ...(kind === 'films' ? [] : [{ key: 'shows', value: 24, titles: 24 }]),
      ...(kind === 'films'
        ? []
        : [{ key: 'episodes', value: 1260, titles: 24 }]),
      { key: 'directors', value: 96, titles: 180 },
      { key: 'countries', value: 18, titles: 211 },
      { key: 'streak', value: 14, titles: 38 },
      { key: 'busy', value: 31, titles: 70 },
      { key: 'finished', value: 9, titles: 9 },
      { key: 'first', value: 200, titles: 187 },
      { key: 'repeats', value: 40, titles: 22 },
    ] as StatsOpening['values']['numbers'],
    months: months([6, 9, 5, 13, 10, 8, 16, 12, 7, 18, 21, 14]),
    years:
      year === null
        ? [2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026].map(
            (y, i) =>
              bar(`year:${y}`, [9, 12, 0, 40, 22, 18, 25, 31, 38, 16][i] ?? 0),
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
    streak: { weeks: 14, start: '2025-08-04', end: '2025-11-09' },
    ratings: {
      count: 177,
      mean: 7.7,
      bars: RATED.map((n, i) => bar(`rating:${i + 1}`, n)),
    },
  })

export const FEW_TITLES = withTitles({
  minutes: 210,
  withoutDuration: 0,
  titles: 2,
  viewings: 2,
  undated: 0,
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
  streak: { weeks: 1, start: '2026-03-07', end: '2026-03-07' },
  ratings: {
    count: 1,
    mean: 8,
    bars: Array.from({ length: 10 }, (_, i) =>
      bar(`rating:${i + 1}`, i === 7 ? 1 : 0),
    ),
  },
})
