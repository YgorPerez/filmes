import type { PublicStats, PublicYearInReview } from '@filmes/engine'

// The Estatísticas and the Retrospectiva the Perfil's screen stories (#2723)
// show: Olga's, as the engine reads Bruno's of the fixture (`tests/fixture/`),
// under her handle.

export const PUBLIC_STATS: PublicStats = {
  handle: 'olga',
  name: 'Olga',
  period: 'all',
  reviewYears: [2025],
  progress: {
    lists: [],
    awards: [],
    topRated: {
      seen: 0,
      total: 2,
      titles: [
        {
          filmId: 'tt9000104',
          seen: false,
          title: 'As Horas Lentas',
          year: 2021,
        },
        {
          filmId: 'tt9003401',
          seen: false,
          title: 'Sombra Morna',
          year: 2019,
        },
      ],
    },
    series: {
      complete: [],
      almostComplete: [
        {
          key: 'Q9001903',
          label: 'Trilogia da Fronteira',
          seen: 1,
          titles: [
            {
              filmId: 'tt9001903',
              title: 'Fronteira II',
              year: 2012,
              seen: false,
            },
            {
              filmId: 'tt9000401',
              title: 'Fronteira',
              year: 2008,
              seen: true,
            },
          ],
          total: 2,
          missing: {
            filmId: 'tt9001903',
            title: 'Fronteira II',
            year: 2012,
          },
        },
      ],
    },
  },
  decades: [
    {
      decade: 2000,
      films: 1,
      rated: 1,
      mean: 10,
      titles: [
        {
          filmId: 'tt9000401',
          title: 'Fronteira',
          year: 2008,
          rating: 10,
        },
      ],
    },
    {
      decade: 2010,
      films: 9,
      rated: 9,
      mean: 7.666666666666667,
      titles: [
        {
          filmId: 'tt9000101',
          title: 'O Farol de Areia',
          year: 2012,
          rating: 10,
        },
        {
          filmId: 'tt9000102',
          title: 'Maré Baixa',
          year: 2015,
          rating: 9,
        },
        {
          filmId: 'tt9000201',
          title: 'Ponte Aérea',
          year: 2016,
          rating: 9,
        },
        {
          filmId: 'tt9000103',
          title: 'Cidade de Vidro',
          year: 2018,
          rating: 8,
        },
        {
          filmId: 'tt9000402',
          title: 'Inverno em Lisboa',
          year: 2011,
          rating: 8,
        },
        {
          filmId: 'tt9000301',
          title: 'Jardim Suspenso',
          year: 2017,
          rating: 8,
        },
        {
          filmId: 'tt9000202',
          title: 'O Último Bonde',
          year: 2019,
          rating: 8,
        },
        {
          filmId: 'tt9000303',
          title: 'Rio Abaixo',
          year: 2014,
          rating: 7,
        },
        {
          filmId: 'tt9000501',
          title: 'Barulho',
          year: 2013,
          rating: 2,
        },
      ],
    },
    {
      decade: 2020,
      films: 1,
      rated: 1,
      mean: 4,
      titles: [
        {
          filmId: 'tt9000503',
          title: 'Asfalto Quente',
          year: 2020,
          rating: 4,
        },
      ],
    },
  ],
  calendar: {
    months: [],
    weeks: [],
    weekdays: [],
    days: [],
    busyDays: 0,
    streak: null,
    repeats: {
      first: 0,
      repeats: 0,
    },
    released: null,
    years: [],
    titles: {
      years: {},
      months: {},
      weekdays: [],
    },
  },
  genres: {
    mostWatched: [
      {
        key: 'Drama',
        label: 'Drama',
        films: 3,
        rated: 3,
        mean: 9,
        titles: [
          {
            filmId: 'tt9000101',
            title: 'O Farol de Areia',
            year: 2012,
            rating: 10,
          },
          {
            filmId: 'tt9000102',
            title: 'Maré Baixa',
            year: 2015,
            rating: 9,
          },
          {
            filmId: 'tt9000103',
            title: 'Cidade de Vidro',
            year: 2018,
            rating: 8,
          },
        ],
      },
      {
        key: 'Crime',
        label: 'Crime',
        films: 1,
        rated: 1,
        mean: 8,
        titles: [
          {
            filmId: 'tt9000103',
            title: 'Cidade de Vidro',
            year: 2018,
            rating: 8,
          },
        ],
      },
      {
        key: 'Romance',
        label: 'Romance',
        films: 1,
        rated: 1,
        mean: 9,
        titles: [
          {
            filmId: 'tt9000102',
            title: 'Maré Baixa',
            year: 2015,
            rating: 9,
          },
        ],
      },
    ],
    highestRated: [
      {
        key: 'Drama',
        label: 'Drama',
        films: 3,
        rated: 3,
        mean: 9,
        titles: [
          {
            filmId: 'tt9000101',
            title: 'O Farol de Areia',
            year: 2012,
            rating: 10,
          },
          {
            filmId: 'tt9000102',
            title: 'Maré Baixa',
            year: 2015,
            rating: 9,
          },
          {
            filmId: 'tt9000103',
            title: 'Cidade de Vidro',
            year: 2018,
            rating: 8,
          },
        ],
      },
    ],
  },
  countries: {
    mostWatched: [
      {
        key: 'Q9055401',
        label: 'Brasil',
        films: 3,
        rated: 3,
        mean: 9,
        titles: [
          {
            filmId: 'tt9000101',
            title: 'O Farol de Areia',
            year: 2012,
            rating: 10,
          },
          {
            filmId: 'tt9000102',
            title: 'Maré Baixa',
            year: 2015,
            rating: 9,
          },
          {
            filmId: 'tt9000103',
            title: 'Cidade de Vidro',
            year: 2018,
            rating: 8,
          },
        ],
      },
      {
        key: 'Q9055402',
        label: 'Portugal',
        films: 1,
        rated: 1,
        mean: 8,
        titles: [
          {
            filmId: 'tt9000402',
            title: 'Inverno em Lisboa',
            year: 2011,
            rating: 8,
          },
        ],
      },
    ],
    highestRated: [
      {
        key: 'Q9055401',
        label: 'Brasil',
        films: 3,
        rated: 3,
        mean: 9,
        titles: [
          {
            filmId: 'tt9000101',
            title: 'O Farol de Areia',
            year: 2012,
            rating: 10,
          },
          {
            filmId: 'tt9000102',
            title: 'Maré Baixa',
            year: 2015,
            rating: 9,
          },
          {
            filmId: 'tt9000103',
            title: 'Cidade de Vidro',
            year: 2018,
            rating: 8,
          },
        ],
      },
    ],
  },
  languages: {
    mostWatched: [
      {
        key: 'Q5146',
        label: 'português',
        films: 4,
        rated: 4,
        mean: 8.75,
        titles: [
          {
            filmId: 'tt9000101',
            title: 'O Farol de Areia',
            year: 2012,
            rating: 10,
          },
          {
            filmId: 'tt9000102',
            title: 'Maré Baixa',
            year: 2015,
            rating: 9,
          },
          {
            filmId: 'tt9000103',
            title: 'Cidade de Vidro',
            year: 2018,
            rating: 8,
          },
          {
            filmId: 'tt9000301',
            title: 'Jardim Suspenso',
            year: 2017,
            rating: 8,
          },
        ],
      },
      {
        key: 'Q1860',
        label: 'inglês',
        films: 3,
        rated: 3,
        mean: 9,
        titles: [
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
            filmId: 'tt9000202',
            title: 'O Último Bonde',
            year: 2019,
            rating: 8,
          },
        ],
      },
      {
        key: 'Q1321',
        label: 'espanhol',
        films: 1,
        rated: 1,
        mean: 8,
        titles: [
          {
            filmId: 'tt9000301',
            title: 'Jardim Suspenso',
            year: 2017,
            rating: 8,
          },
        ],
      },
    ],
    highestRated: [
      {
        key: 'Q1860',
        label: 'inglês',
        films: 3,
        rated: 3,
        mean: 9,
        titles: [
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
            filmId: 'tt9000202',
            title: 'O Último Bonde',
            year: 2019,
            rating: 8,
          },
        ],
      },
      {
        key: 'Q5146',
        label: 'português',
        films: 4,
        rated: 4,
        mean: 8.75,
        titles: [
          {
            filmId: 'tt9000101',
            title: 'O Farol de Areia',
            year: 2012,
            rating: 10,
          },
          {
            filmId: 'tt9000102',
            title: 'Maré Baixa',
            year: 2015,
            rating: 9,
          },
          {
            filmId: 'tt9000103',
            title: 'Cidade de Vidro',
            year: 2018,
            rating: 8,
          },
          {
            filmId: 'tt9000301',
            title: 'Jardim Suspenso',
            year: 2017,
            rating: 8,
          },
        ],
      },
    ],
  },
  crew: {
    directors: {
      mostWatched: [
        {
          key: 'Q9000001',
          label: 'Helena Prado',
          films: 3,
          rated: 3,
          mean: 9,
          titles: [
            {
              filmId: 'tt9000101',
              title: 'O Farol de Areia',
              year: 2012,
              rating: 10,
            },
            {
              filmId: 'tt9000102',
              title: 'Maré Baixa',
              year: 2015,
              rating: 9,
            },
            {
              filmId: 'tt9000103',
              title: 'Cidade de Vidro',
              year: 2018,
              rating: 8,
            },
          ],
        },
        {
          key: 'Q9000005',
          label: 'Caio Brandão',
          films: 2,
          rated: 2,
          mean: 3,
          titles: [
            {
              filmId: 'tt9000503',
              title: 'Asfalto Quente',
              year: 2020,
              rating: 4,
            },
            {
              filmId: 'tt9000501',
              title: 'Barulho',
              year: 2013,
              rating: 2,
            },
          ],
        },
        {
          key: 'Q9000003',
          label: 'Marta Quintal',
          films: 2,
          rated: 2,
          mean: 7.5,
          titles: [
            {
              filmId: 'tt9000301',
              title: 'Jardim Suspenso',
              year: 2017,
              rating: 8,
            },
            {
              filmId: 'tt9000303',
              title: 'Rio Abaixo',
              year: 2014,
              rating: 7,
            },
          ],
        },
        {
          key: 'Q9000002',
          label: 'Otávio Lins',
          films: 2,
          rated: 2,
          mean: 8.5,
          titles: [
            {
              filmId: 'tt9000201',
              title: 'Ponte Aérea',
              year: 2016,
              rating: 9,
            },
            {
              filmId: 'tt9000202',
              title: 'O Último Bonde',
              year: 2019,
              rating: 8,
            },
          ],
        },
        {
          key: 'Q9000004',
          label: 'Rui Tavares',
          films: 2,
          rated: 2,
          mean: 9,
          titles: [
            {
              filmId: 'tt9000401',
              title: 'Fronteira',
              year: 2008,
              rating: 10,
            },
            {
              filmId: 'tt9000402',
              title: 'Inverno em Lisboa',
              year: 2011,
              rating: 8,
            },
          ],
        },
      ],
      highestRated: [
        {
          key: 'Q9000001',
          label: 'Helena Prado',
          films: 3,
          rated: 3,
          mean: 9,
          titles: [
            {
              filmId: 'tt9000101',
              title: 'O Farol de Areia',
              year: 2012,
              rating: 10,
            },
            {
              filmId: 'tt9000102',
              title: 'Maré Baixa',
              year: 2015,
              rating: 9,
            },
            {
              filmId: 'tt9000103',
              title: 'Cidade de Vidro',
              year: 2018,
              rating: 8,
            },
          ],
        },
      ],
    },
    cast: {
      mostWatched: [
        {
          key: 'Q9001902',
          label: 'Rita Lobo',
          films: 1,
          rated: 1,
          mean: 9,
          titles: [
            {
              filmId: 'tt9000201',
              title: 'Ponte Aérea',
              year: 2016,
              rating: 9,
            },
          ],
        },
      ],
      highestRated: [],
    },
    writers: {
      mostWatched: [
        {
          key: 'Q9001901',
          label: 'Ana Ruiz',
          films: 1,
          rated: 1,
          mean: 10,
          titles: [
            {
              filmId: 'tt9000101',
              title: 'O Farol de Areia',
              year: 2012,
              rating: 10,
            },
          ],
        },
      ],
      highestRated: [],
    },
    cinematographers: {
      mostWatched: [],
      highestRated: [],
    },
    producers: {
      mostWatched: [],
      highestRated: [],
    },
    composers: {
      mostWatched: [],
      highestRated: [],
    },
    studios: {
      mostWatched: [],
      highestRated: [],
    },
  },
  mostWatchedFilms: [],
  crowd: {
    count: 0,
    mean: null,
    shareAbove: null,
    mostAbove: [],
    mostBelow: [],
  },
  ratings: {
    count: 11,
    mean: 7.545454545454546,
    buckets: [
      {
        rating: 1,
        count: 0,
      },
      {
        rating: 2,
        count: 1,
      },
      {
        rating: 3,
        count: 0,
      },
      {
        rating: 4,
        count: 1,
      },
      {
        rating: 5,
        count: 0,
      },
      {
        rating: 6,
        count: 0,
      },
      {
        rating: 7,
        count: 1,
      },
      {
        rating: 8,
        count: 4,
      },
      {
        rating: 9,
        count: 2,
      },
      {
        rating: 10,
        count: 2,
      },
    ],
    showRatings: 0,
  },
  themes: {
    tags: {
      mostWatched: [],
      highestRated: [],
    },
    moods: {
      mostWatched: [
        {
          key: 'romântico',
          label: 'romântico',
          films: 1,
          rated: 1,
          mean: 9,
          titles: [
            {
              filmId: 'tt9000102',
              title: 'Maré Baixa',
              year: 2015,
              rating: 9,
            },
          ],
        },
      ],
      highestRated: [],
    },
  },
  totals: {
    films: 11,
    viewings: 12,
    minutes: 1186,
    withoutDuration: 0,
    directors: 5,
    countries: 2,
  },
  shows: {
    shows: 0,
    episodes: 0,
    minutes: 0,
    withoutDuration: 0,
    started: 0,
    finished: [],
    months: [],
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
  tabs: {
    years: [],
    shows: false,
  },
}

export const PUBLIC_REVIEW: PublicYearInReview = {
  handle: 'olga',
  name: 'Olga',
  person: 'olga',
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
