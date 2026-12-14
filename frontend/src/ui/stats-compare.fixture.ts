// Comparisons for the stories and the tests of the page (#622): two
// Pessoas with many films in common, and two that share too few Notas for
// a Compatibilidade.

import type { CompareSide, CompareStats, StatsItem } from '@filmes/engine'

const item = (label: string, films: number): StatsItem => ({
  key: label,
  label,
  films,
  rated: films,
  mean: 8,
  titles: [],
})

const side = (
  person: string,
  name: string,
  counts: readonly number[],
  more: Partial<CompareSide> = {},
): CompareSide => {
  const notas = counts.reduce((sum, n) => sum + n, 0)
  const total = counts.reduce((sum, n, i) => sum + n * (i + 1), 0)
  return {
    person,
    name,
    films: notas + 40,
    ratings: {
      count: notas,
      mean: notas === 0 ? null : total / notas,
      buckets:
        notas === 0 ? [] : counts.map((count, i) => ({ rating: i + 1, count })),
      showRatings: 0,
    },
    genres: { mostWatched: [], highestRated: [] },
    decades: [],
    directors: { mostWatched: [], highestRated: [] },
    ...more,
  }
}

const BRUNO = side('bruno', 'Bruno', [1, 0, 2, 4, 9, 18, 40, 52, 31, 12], {
  genres: {
    mostWatched: [
      item('Drama', 120),
      item('Comédia', 48),
      item('Suspense', 30),
    ],
    highestRated: [],
  },
  decades: [
    { decade: 1990, films: 40, rated: 30, mean: 7.8, titles: [] },
    { decade: 2010, films: 120, rated: 100, mean: 7.1, titles: [] },
  ],
  directors: {
    mostWatched: [item('Helena Prado', 6), item('Rui Tavares', 3)],
    highestRated: [],
  },
})

const QUIM = side('quim', 'Quim', [0, 1, 1, 2, 3, 4, 3, 2, 1, 1], {
  genres: {
    mostWatched: [item('Comédia', 9), item('Drama', 6)],
    highestRated: [],
  },
  decades: [{ decade: 2000, films: 12, rated: 10, mean: 6.4, titles: [] }],
})

export const CLOSE: CompareStats = {
  people: [BRUNO, QUIM],
  minShared: 10,
  bothSeen: 31,
  shared: 18,
  agreement: 0.72,
  bothLoved: [
    {
      filmId: 'tt9000201',
      title: 'Ponte Aérea',
      year: 2016,
      mine: 9,
      theirs: 10,
    },
    {
      filmId: 'tt9000102',
      title: 'Maré Baixa',
      year: 2015,
      mine: 9,
      theirs: 9,
    },
  ],
  disagreements: [
    { filmId: 'tt9000501', title: 'Barulho', year: 2013, mine: 2, theirs: 9 },
    {
      filmId: 'tt9000401',
      title: 'Fronteira',
      year: null,
      mine: 10,
      theirs: 4,
    },
  ],
}

export const FEW: CompareStats = {
  people: [BRUNO, side('iara', 'Iara', [])],
  minShared: 10,
  bothSeen: 3,
  shared: 1,
  agreement: null,
  bothLoved: [],
  disagreements: [],
}

/** A heavy rater beside another (#1289): more films both loved than the
 * first five. */
export const LONG: CompareStats = {
  ...CLOSE,
  bothLoved: Array.from({ length: 8 }, (_, i) => ({
    filmId: `tt90003${String(i).padStart(2, '0')}`,
    title: `Filme ${i + 1}`,
    year: 2010 + i,
    mine: 9,
    theirs: 9,
  })),
}
