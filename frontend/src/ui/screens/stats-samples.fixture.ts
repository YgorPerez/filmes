import type { PublicYearInReview } from '@filmes/engine'
import { HIGHLIGHTS } from './stats-highlights-samples.fixture'

// The Estatísticas and the Retrospectiva the Perfil's screen stories (#2723)
// show: Olga's, as the engine reads Bruno's of the fixture (`tests/fixture/`),
// under her handle.

export const PUBLIC_REVIEW: PublicYearInReview = {
  handle: 'olga',
  name: 'Olga',
  person: 'olga',
  highlights: HIGHLIGHTS('all'),
  year: 2025,
  totals: {
    films: 7,
    viewings: 8,
    minutes: 862,
    withoutDuration: 0,
  },
  first: {
    filmId: 'tt9000303',
    title: 'Rio Abaixo',
    year: 2014,
    rating: 7,
    count: 1,
    date: '2025-02-10',
    repeat: false,
  },
  last: {
    filmId: 'tt9000103',
    title: 'Cidade de Vidro',
    year: 2018,
    rating: 8,
    count: 7,
    date: '2025-08-16',
    repeat: false,
  },
  milestones: [],
  top: [
    {
      filmId: 'tt9000101',
      title: 'O Farol de Areia',
      year: 2012,
      rating: 10,
    },
    {
      filmId: 'tt9000401',
      title: 'Fronteira',
      year: 2008,
      rating: 10,
    },
    {
      filmId: 'tt9000201',
      title: 'Ponte Aérea',
      year: 2016,
      rating: 9,
    },
    {
      filmId: 'tt9000102',
      title: 'Maré Baixa',
      year: 2015,
      rating: 9,
    },
    {
      filmId: 'tt9000202',
      title: 'O Último Bonde',
      year: 2019,
      rating: 8,
    },
  ],
  director: null,
  actor: null,
  repeats: {
    first: 7,
    repeats: 1,
  },
  released: {
    inYear: 0,
    earlier: 7,
  },
  streak: null,
  shows: {
    shows: 0,
    episodes: 0,
    minutes: 0,
    withoutDuration: 0,
    started: 0,
    finished: [],
    months: [
      {
        month: '2025-01',
        episodes: 0,
      },
      {
        month: '2025-02',
        episodes: 0,
      },
      {
        month: '2025-03',
        episodes: 0,
      },
      {
        month: '2025-04',
        episodes: 0,
      },
      {
        month: '2025-05',
        episodes: 0,
      },
      {
        month: '2025-06',
        episodes: 0,
      },
      {
        month: '2025-07',
        episodes: 0,
      },
      {
        month: '2025-08',
        episodes: 0,
      },
      {
        month: '2025-09',
        episodes: 0,
      },
      {
        month: '2025-10',
        episodes: 0,
      },
      {
        month: '2025-11',
        episodes: 0,
      },
      {
        month: '2025-12',
        episodes: 0,
      },
    ],
    years: [],
    mostWatched: [],
    creators: {
      mostWatched: [],
      highestRated: [],
    },
    genres: {
      mostWatched: [],
      highestRated: [],
    },
  },
}
