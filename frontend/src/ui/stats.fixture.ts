// Estatísticas for the stories and the tests of the page (#620): a Pessoa
// with many films, one with few Notas, and one with nothing seen.

import type { PersonStats, StatsItem, StatsRanking } from '@filmes/engine'
import type { StatsPage } from '#/platform/stats'

const item = (
  label: string,
  films: number,
  mean: number | null,
  rated = films,
): StatsItem => ({
  key: label,
  label,
  films,
  rated: mean === null ? 0 : rated,
  mean,
  titles: [
    { filmId: 'tt0000001', title: 'O Farol de Areia', year: 2012, rating: 9 },
  ],
})

const ranking = (
  watched: readonly StatsItem[],
  rated: readonly StatsItem[] = [],
): StatsRanking => ({ mostWatched: watched, highestRated: rated })

const EMPTY_RANKING = ranking([])

const CALENDAR: PersonStats['calendar'] = {
  months: [],
  weeks: [],
  weekdays: [],
  busyDays: 0,
  streak: null,
  repeats: { first: 0, repeats: 0 },
  released: null,
  years: [],
}

const CROWD: PersonStats['crowd'] = {
  count: 0,
  mean: null,
  shareAbove: null,
  mostAbove: [],
  mostBelow: [],
}

const EMPTY_CREW: PersonStats['crew'] = {
  directors: EMPTY_RANKING,
  cast: EMPTY_RANKING,
  writers: EMPTY_RANKING,
  cinematographers: EMPTY_RANKING,
  producers: EMPTY_RANKING,
  composers: EMPTY_RANKING,
  studios: EMPTY_RANKING,
}

const NOTHING: PersonStats = {
  person: 'iara',
  period: 'all',
  totals: {
    films: 0,
    minutes: 0,
    withoutDuration: 0,
    directors: 0,
    countries: 0,
  },
  ratings: { count: 0, mean: null, buckets: [] },
  decades: [],
  calendar: CALENDAR,
  genres: EMPTY_RANKING,
  countries: EMPTY_RANKING,
  languages: EMPTY_RANKING,
  crew: EMPTY_CREW,
  mostWatchedFilms: [],
  crowd: CROWD,
  themes: { tags: EMPTY_RANKING, moods: EMPTY_RANKING },
  progress: {
    lists: [],
    awards: [],
    topRated: { seen: 0, total: 0 },
    series: { complete: [], almostComplete: [] },
    watchlist: { current: 0, listed: 0, seen: 0 },
  },
}

const buckets = (counts: readonly number[]) =>
  counts.map((count, i) => ({ rating: i + 1, count }))

/** Bruno: hundreds of films, Notas all over, every ranking filled. */
export const FULL: StatsPage = {
  name: 'Bruno',
  reviewYears: [2025, 2024],
  stats: {
    ...NOTHING,
    person: 'bruno',
    totals: {
      films: 412,
      minutes: 49_830,
      withoutDuration: 3,
      directors: 251,
      countries: 38,
    },
    ratings: {
      count: 318,
      mean: 7.24,
      buckets: buckets([2, 4, 9, 14, 30, 48, 71, 80, 42, 18]),
    },
    decades: [
      { decade: 1950, films: 6, rated: 4, mean: 8.5 },
      { decade: 1970, films: 21, rated: 15, mean: 8.1 },
      { decade: 1990, films: 74, rated: 60, mean: 7.6 },
      { decade: 2000, films: 120, rated: 98, mean: 7.1 },
      { decade: 2010, films: 141, rated: 102, mean: 7.0 },
      { decade: 2020, films: 50, rated: 39, mean: 6.9 },
    ],
    genres: ranking(
      [
        item('Drama', 260, 7.4),
        item('Comédia', 98, 6.8),
        item('Suspense', 64, 7.1),
      ],
      [item('Documentário', 12, 8.6), item('Drama', 260, 7.4)],
    ),
    countries: ranking(
      [item('Brasil', 90, 7.5), item('Estados Unidos', 180, 7)],
      [item('Japão', 14, 8.2)],
    ),
    languages: ranking(
      [item('português', 92, 7.5)],
      [item('japonês', 13, 8.1)],
    ),
    crew: {
      ...EMPTY_CREW,
      directors: ranking(
        [item('Helena Prado', 7, 8.9), item('Akira Kurosawa', 5, 9.2)],
        [item('Akira Kurosawa', 5, 9.2), item('Helena Prado', 7, 8.9)],
      ),
      cast: ranking([item('Fernanda Montenegro', 6, 8.4)]),
    },
    themes: {
      tags: ranking([item('lugar pequeno', 40, 7.8)]),
      moods: ranking([item('leve', 120, 7.1)], [item('sombrio', 30, 8)]),
    },
    mostWatchedFilms: [
      {
        filmId: 'tt0000001',
        title: 'O Farol de Areia',
        year: 2012,
        rating: 10,
        viewings: 4,
      },
      {
        filmId: 'tt0000002',
        title: 'Maré Baixa',
        year: 2015,
        rating: 8,
        viewings: 2,
      },
    ],
  },
}

/** Quim: four films, two Notas: nothing has enough for "Maior nota". */
export const FEW: StatsPage = {
  name: 'Quim',
  reviewYears: [],
  stats: {
    ...NOTHING,
    person: 'quim',
    totals: {
      films: 4,
      minutes: 0,
      withoutDuration: 4,
      directors: 3,
      countries: 1,
    },
    ratings: {
      count: 2,
      mean: 8,
      buckets: buckets([0, 0, 0, 0, 0, 0, 1, 0, 1, 0]),
    },
    decades: [{ decade: 2010, films: 4, rated: 2, mean: 8 }],
    genres: ranking([item('Drama', 3, 8, 2), item('Romance', 1, null)]),
  },
}

/** Iara: nothing seen yet. */
export const EMPTY: StatsPage = {
  name: 'Iara',
  stats: NOTHING,
  reviewYears: [],
}
