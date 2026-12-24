import type {
  CompareScreen,
  GroupStatsScreen,
  GroupYearInReviewScreen,
  StatsScreen,
  YearInReviewScreen,
} from '../stats'
import { MANY_TITLES } from './stats-opening-samples.fixture'

// The Estatísticas the people's and the Casas' screen stories (#2723) show:
// what the engine reads of the fixture (`tests/fixture/`) for Bruno, Iara and
// the Casa do Bruno, with four made-up Sessões of 2025 for the group's
// sections, which the fixture has none of.

type Page<C extends (props: never) => unknown> = NonNullable<
  Exclude<Parameters<C>[0]['page'], { soon: true }>
>

export const BRUNO_STATS: Page<typeof StatsScreen> = {
  name: 'Bruno',
  opening: MANY_TITLES('all', null),
  stats: {
    person: 'bruno',
    period: 'all',
    list: null,
    kind: 'films',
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
    progress: {
      filmLists: [],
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
      watchlist: {
        current: 0,
        listed: 0,
        seen: 0,
        titles: [],
      },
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
  },
  reviewYears: [2025],
}

export const BRUNO_IARA: Page<typeof CompareScreen> = {
  people: [
    {
      person: 'bruno',
      name: 'Bruno',
      films: 11,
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
    },
    {
      person: 'iara',
      name: 'Iara',
      films: 2,
      ratings: {
        count: 2,
        mean: 7,
        buckets: [
          {
            rating: 1,
            count: 0,
          },
          {
            rating: 2,
            count: 0,
          },
          {
            rating: 3,
            count: 0,
          },
          {
            rating: 4,
            count: 0,
          },
          {
            rating: 5,
            count: 0,
          },
          {
            rating: 6,
            count: 1,
          },
          {
            rating: 7,
            count: 0,
          },
          {
            rating: 8,
            count: 1,
          },
          {
            rating: 9,
            count: 0,
          },
          {
            rating: 10,
            count: 0,
          },
        ],
        showRatings: 0,
      },
      genres: {
        mostWatched: [
          {
            key: 'Drama',
            label: 'Drama',
            films: 1,
            rated: 1,
            mean: 6,
            titles: [
              {
                filmId: 'tt9000101',
                title: 'O Farol de Areia',
                year: 2012,
                rating: 6,
              },
            ],
          },
        ],
        highestRated: [],
      },
      decades: [
        {
          decade: 2000,
          films: 1,
          rated: 1,
          mean: 8,
          titles: [
            {
              filmId: 'tt9000401',
              title: 'Fronteira',
              year: 2008,
              rating: 8,
            },
          ],
        },
        {
          decade: 2010,
          films: 1,
          rated: 1,
          mean: 6,
          titles: [
            {
              filmId: 'tt9000101',
              title: 'O Farol de Areia',
              year: 2012,
              rating: 6,
            },
          ],
        },
      ],
      directors: {
        mostWatched: [
          {
            key: 'Q9000001',
            label: 'Helena Prado',
            films: 1,
            rated: 1,
            mean: 6,
            titles: [
              {
                filmId: 'tt9000101',
                title: 'O Farol de Areia',
                year: 2012,
                rating: 6,
              },
            ],
          },
          {
            key: 'Q9000004',
            label: 'Rui Tavares',
            films: 1,
            rated: 1,
            mean: 8,
            titles: [
              {
                filmId: 'tt9000401',
                title: 'Fronteira',
                year: 2008,
                rating: 8,
              },
            ],
          },
        ],
        highestRated: [],
      },
    },
  ],
  minShared: 10,
  bothSeen: 2,
  shared: 2,
  agreement: null,
  bothLoved: [
    {
      filmId: 'tt9000401',
      title: 'Fronteira',
      year: 2008,
      mine: 10,
      theirs: 8,
    },
  ],
  disagreements: [],
}

export const BRUNO_REVIEW: Page<typeof YearInReviewScreen> = {
  name: 'Bruno',
  review: {
    person: 'bruno',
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
    sessions: 4,
    favouriteChoice: {
      session: '2025-11-14-casa',
      date: '2025-11-14',
      film: 'tt9000101',
      title: 'O Farol de Areia',
      pickedBy: ['bruno'],
      rating: 10,
      reaction: null,
    },
  },
  covers: {},
}

export const GROUP_STATS: Page<typeof GroupStatsScreen> = {
  people: [
    {
      slug: 'bruno',
      name: 'Bruno',
    },
    {
      slug: 'iara',
      name: 'Iara',
    },
  ],
  stats: {
    people: ['bruno', 'iara'],
    sessions: 4,
    withFeedback: 4,
    versionsPerSession: 1.5,
    chosen: [
      {
        session: '2025-11-14-casa',
        date: '2025-11-14',
        film: 'tt9000101',
        title: 'O Farol de Areia',
        reactions: [
          {
            person: 'bruno',
            rating: 10,
            reaction: null,
          },
          {
            person: 'iara',
            rating: 8,
            reaction: null,
          },
        ],
        pickedBy: ['bruno'],
      },
      {
        session: '2025-09-06-casa',
        date: '2025-09-06',
        film: 'tt9000201',
        title: 'Ponte Aérea',
        reactions: [
          {
            person: 'bruno',
            rating: 9,
            reaction: null,
          },
          {
            person: 'iara',
            rating: 4,
            reaction: null,
          },
        ],
        pickedBy: ['iara'],
      },
      {
        session: '2025-06-21-casa',
        date: '2025-06-21',
        film: 'tt9000401',
        title: 'Fronteira',
        reactions: [
          {
            person: 'bruno',
            rating: 10,
            reaction: null,
          },
          {
            person: 'iara',
            rating: 8,
            reaction: null,
          },
        ],
        pickedBy: ['bruno'],
      },
      {
        session: '2025-03-08-casa',
        date: '2025-03-08',
        film: 'tt9000303',
        title: 'Rio Abaixo',
        reactions: [
          {
            person: 'bruno',
            rating: 7,
            reaction: null,
          },
          {
            person: 'iara',
            rating: null,
            reaction: 'disliked',
          },
        ],
        pickedBy: [],
      },
    ],
    pickedBy: [
      {
        name: 'bruno',
        count: 2,
      },
      {
        name: 'iara',
        count: 1,
      },
    ],
    mostSwapped: [
      {
        film: 'tt9000501',
        title: 'Barulho',
        count: 3,
        by: [
          {
            name: 'iara',
            count: 2,
          },
          {
            name: 'bruno',
            count: 1,
          },
        ],
      },
    ],
    moods: [
      {
        name: 'leve',
        count: 3,
      },
      {
        name: 'pra pensar',
        count: 1,
      },
    ],
    constraints: [
      {
        name: 'até 2h',
        count: 2,
      },
    ],
    satisfaction: [
      {
        session: '2025-03-08-casa',
        date: '2025-03-08',
        people: [
          {
            person: 'bruno',
            satisfaction: 0.62,
          },
          {
            person: 'iara',
            satisfaction: 0.48,
          },
        ],
        disagreement: 0.22,
      },
      {
        session: '2025-06-21-casa',
        date: '2025-06-21',
        people: [
          {
            person: 'bruno',
            satisfaction: 0.71,
          },
          {
            person: 'iara',
            satisfaction: 0.6,
          },
        ],
        disagreement: 0.11,
      },
      {
        session: '2025-09-06-casa',
        date: '2025-09-06',
        people: [
          {
            person: 'bruno',
            satisfaction: 0.74,
          },
          {
            person: 'iara',
            satisfaction: 0.52,
          },
        ],
        disagreement: 0.22,
      },
      {
        session: '2025-11-14-casa',
        date: '2025-11-14',
        people: [
          {
            person: 'bruno',
            satisfaction: 0.8,
          },
          {
            person: 'iara',
            satisfaction: 0.64,
          },
        ],
        disagreement: 0.16,
      },
    ],
    bets: [
      {
        person: 'bruno',
        successes: 3,
        failures: 1,
        rate: 0.75,
      },
      {
        person: 'iara',
        successes: 1,
        failures: 2,
        rate: 0.3333,
      },
    ],
    compatibility: [
      {
        people: ['bruno', 'iara'],
        shared: 2,
        agreement: 0.72,
      },
    ],
  },
  names: {
    bruno: 'Bruno',
    iara: 'Iara',
  },
  covers: {},
  reviewYears: [2025],
}

export const GROUP_REVIEW: Page<typeof GroupYearInReviewScreen> = {
  people: [
    {
      slug: 'bruno',
      name: 'Bruno',
    },
    {
      slug: 'iara',
      name: 'Iara',
    },
  ],
  review: {
    household: null,
    people: ['bruno', 'iara'],
    year: 2025,
    sessions: 4,
    withFeedback: 4,
    chosen: [
      {
        session: '2025-11-14-casa',
        date: '2025-11-14',
        film: 'tt9000101',
        title: 'O Farol de Areia',
        reactions: [
          {
            person: 'bruno',
            rating: 10,
            reaction: null,
          },
          {
            person: 'iara',
            rating: 8,
            reaction: null,
          },
        ],
        pickedBy: ['bruno'],
      },
      {
        session: '2025-09-06-casa',
        date: '2025-09-06',
        film: 'tt9000201',
        title: 'Ponte Aérea',
        reactions: [
          {
            person: 'bruno',
            rating: 9,
            reaction: null,
          },
          {
            person: 'iara',
            rating: 4,
            reaction: null,
          },
        ],
        pickedBy: ['iara'],
      },
      {
        session: '2025-06-21-casa',
        date: '2025-06-21',
        film: 'tt9000401',
        title: 'Fronteira',
        reactions: [
          {
            person: 'bruno',
            rating: 10,
            reaction: null,
          },
          {
            person: 'iara',
            rating: 8,
            reaction: null,
          },
        ],
        pickedBy: ['bruno'],
      },
      {
        session: '2025-03-08-casa',
        date: '2025-03-08',
        film: 'tt9000303',
        title: 'Rio Abaixo',
        reactions: [
          {
            person: 'bruno',
            rating: 7,
            reaction: null,
          },
          {
            person: 'iara',
            rating: null,
            reaction: 'disliked',
          },
        ],
        pickedBy: [],
      },
    ],
    pickedBy: [
      {
        name: 'bruno',
        count: 2,
      },
      {
        name: 'iara',
        count: 1,
      },
    ],
    mostLiked: {
      session: '2025-11-14-casa',
      date: '2025-11-14',
      film: 'tt9000101',
      title: 'O Farol de Areia',
      reactions: [
        {
          person: 'bruno',
          rating: 10,
          reaction: null,
        },
        {
          person: 'iara',
          rating: 8,
          reaction: null,
        },
      ],
      pickedBy: ['bruno'],
      liking: 0.9,
      spread: 0.2,
    },
    mostDivided: {
      session: '2025-09-06-casa',
      date: '2025-09-06',
      film: 'tt9000201',
      title: 'Ponte Aérea',
      reactions: [
        {
          person: 'bruno',
          rating: 9,
          reaction: null,
        },
        {
          person: 'iara',
          rating: 4,
          reaction: null,
        },
      ],
      pickedBy: ['iara'],
      liking: 0.57,
      spread: 0.5,
    },
    satisfaction: {
      session: '2025-11-14-casa',
      date: '2025-11-14',
      people: [
        {
          person: 'bruno',
          satisfaction: 0.8,
        },
        {
          person: 'iara',
          satisfaction: 0.64,
        },
      ],
      disagreement: 0.16,
    },
    bets: [
      {
        person: 'bruno',
        successes: 3,
        failures: 1,
        rate: 0.75,
      },
      {
        person: 'iara',
        successes: 1,
        failures: 2,
        rate: 0.3333,
      },
    ],
    mostSwapped: [
      {
        film: 'tt9000501',
        title: 'Barulho',
        count: 3,
        by: [
          {
            name: 'iara',
            count: 2,
          },
          {
            name: 'bruno',
            count: 1,
          },
        ],
      },
    ],
  },
  covers: {},
}

export const HOUSEHOLD_REVIEW: Page<typeof GroupYearInReviewScreen> = {
  people: [
    {
      slug: 'bruno',
      name: 'Bruno',
    },
    {
      slug: 'iara',
      name: 'Iara',
    },
    {
      slug: 'teo',
      name: 'Teo',
    },
  ],
  review: {
    household: {
      slug: 'casa-do-bruno',
      name: 'Casa do Bruno',
    },
    people: ['bruno', 'iara', 'teo'],
    year: 2025,
    sessions: 4,
    withFeedback: 4,
    chosen: [
      {
        session: '2025-11-14-casa',
        date: '2025-11-14',
        film: 'tt9000101',
        title: 'O Farol de Areia',
        reactions: [
          {
            person: 'bruno',
            rating: 10,
            reaction: null,
          },
          {
            person: 'iara',
            rating: 8,
            reaction: null,
          },
          {
            person: 'teo',
            rating: null,
            reaction: 'liked',
          },
        ],
        pickedBy: ['bruno'],
      },
      {
        session: '2025-09-06-casa',
        date: '2025-09-06',
        film: 'tt9000201',
        title: 'Ponte Aérea',
        reactions: [
          {
            person: 'bruno',
            rating: 9,
            reaction: null,
          },
          {
            person: 'iara',
            rating: 4,
            reaction: null,
          },
          {
            person: 'teo',
            rating: null,
            reaction: 'neutral',
          },
        ],
        pickedBy: ['iara'],
      },
      {
        session: '2025-06-21-casa',
        date: '2025-06-21',
        film: 'tt9000401',
        title: 'Fronteira',
        reactions: [
          {
            person: 'bruno',
            rating: 10,
            reaction: null,
          },
          {
            person: 'iara',
            rating: 8,
            reaction: null,
          },
        ],
        pickedBy: ['bruno'],
      },
      {
        session: '2025-03-08-casa',
        date: '2025-03-08',
        film: 'tt9000303',
        title: 'Rio Abaixo',
        reactions: [
          {
            person: 'bruno',
            rating: 7,
            reaction: null,
          },
          {
            person: 'iara',
            rating: null,
            reaction: 'disliked',
          },
          {
            person: 'teo',
            rating: null,
            reaction: 'liked',
          },
        ],
        pickedBy: ['teo'],
      },
    ],
    pickedBy: [
      {
        name: 'bruno',
        count: 2,
      },
      {
        name: 'iara',
        count: 1,
      },
      {
        name: 'teo',
        count: 1,
      },
    ],
    mostLiked: {
      session: '2025-11-14-casa',
      date: '2025-11-14',
      film: 'tt9000101',
      title: 'O Farol de Areia',
      reactions: [
        {
          person: 'bruno',
          rating: 10,
          reaction: null,
        },
        {
          person: 'iara',
          rating: 8,
          reaction: null,
        },
        {
          person: 'teo',
          rating: null,
          reaction: 'liked',
        },
      ],
      pickedBy: ['bruno'],
      liking: 0.9,
      spread: 0.2,
    },
    mostDivided: {
      session: '2025-09-06-casa',
      date: '2025-09-06',
      film: 'tt9000201',
      title: 'Ponte Aérea',
      reactions: [
        {
          person: 'bruno',
          rating: 9,
          reaction: null,
        },
        {
          person: 'iara',
          rating: 4,
          reaction: null,
        },
        {
          person: 'teo',
          rating: null,
          reaction: 'neutral',
        },
      ],
      pickedBy: ['iara'],
      liking: 0.57,
      spread: 0.5,
    },
    satisfaction: {
      session: '2025-11-14-casa',
      date: '2025-11-14',
      people: [
        {
          person: 'bruno',
          satisfaction: 0.8,
        },
        {
          person: 'iara',
          satisfaction: 0.64,
        },
        {
          person: 'teo',
          satisfaction: 0.74,
        },
      ],
      disagreement: 0.16,
    },
    bets: [
      {
        person: 'bruno',
        successes: 3,
        failures: 1,
        rate: 0.75,
      },
      {
        person: 'iara',
        successes: 1,
        failures: 2,
        rate: 0.3333,
      },
      {
        person: 'teo',
        successes: 2,
        failures: 0,
        rate: 1.0,
      },
    ],
    mostSwapped: [
      {
        film: 'tt9000501',
        title: 'Barulho',
        count: 3,
        by: [
          {
            name: 'iara',
            count: 2,
          },
          {
            name: 'bruno',
            count: 1,
          },
        ],
      },
    ],
  },
  covers: {},
}

export const HOUSEHOLD_STATS: Page<typeof GroupStatsScreen> = {
  people: [
    {
      slug: 'bruno',
      name: 'Bruno',
    },
    {
      slug: 'iara',
      name: 'Iara',
    },
    {
      slug: 'teo',
      name: 'Teo',
    },
  ],
  stats: {
    people: ['bruno', 'iara', 'teo'],
    sessions: 4,
    withFeedback: 4,
    versionsPerSession: 1.5,
    chosen: [
      {
        session: '2025-11-14-casa',
        date: '2025-11-14',
        film: 'tt9000101',
        title: 'O Farol de Areia',
        reactions: [
          {
            person: 'bruno',
            rating: 10,
            reaction: null,
          },
          {
            person: 'iara',
            rating: 8,
            reaction: null,
          },
          {
            person: 'teo',
            rating: null,
            reaction: 'liked',
          },
        ],
        pickedBy: ['bruno'],
      },
      {
        session: '2025-09-06-casa',
        date: '2025-09-06',
        film: 'tt9000201',
        title: 'Ponte Aérea',
        reactions: [
          {
            person: 'bruno',
            rating: 9,
            reaction: null,
          },
          {
            person: 'iara',
            rating: 4,
            reaction: null,
          },
          {
            person: 'teo',
            rating: null,
            reaction: 'neutral',
          },
        ],
        pickedBy: ['iara'],
      },
      {
        session: '2025-06-21-casa',
        date: '2025-06-21',
        film: 'tt9000401',
        title: 'Fronteira',
        reactions: [
          {
            person: 'bruno',
            rating: 10,
            reaction: null,
          },
          {
            person: 'iara',
            rating: 8,
            reaction: null,
          },
        ],
        pickedBy: ['bruno'],
      },
      {
        session: '2025-03-08-casa',
        date: '2025-03-08',
        film: 'tt9000303',
        title: 'Rio Abaixo',
        reactions: [
          {
            person: 'bruno',
            rating: 7,
            reaction: null,
          },
          {
            person: 'iara',
            rating: null,
            reaction: 'disliked',
          },
          {
            person: 'teo',
            rating: null,
            reaction: 'liked',
          },
        ],
        pickedBy: ['teo'],
      },
    ],
    pickedBy: [
      {
        name: 'bruno',
        count: 2,
      },
      {
        name: 'iara',
        count: 1,
      },
      {
        name: 'teo',
        count: 1,
      },
    ],
    mostSwapped: [
      {
        film: 'tt9000501',
        title: 'Barulho',
        count: 3,
        by: [
          {
            name: 'iara',
            count: 2,
          },
          {
            name: 'bruno',
            count: 1,
          },
        ],
      },
    ],
    moods: [
      {
        name: 'leve',
        count: 3,
      },
      {
        name: 'pra pensar',
        count: 1,
      },
    ],
    constraints: [
      {
        name: 'até 2h',
        count: 2,
      },
    ],
    satisfaction: [
      {
        session: '2025-03-08-casa',
        date: '2025-03-08',
        people: [
          {
            person: 'bruno',
            satisfaction: 0.62,
          },
          {
            person: 'iara',
            satisfaction: 0.48,
          },
          {
            person: 'teo',
            satisfaction: 0.7,
          },
        ],
        disagreement: 0.22,
      },
      {
        session: '2025-06-21-casa',
        date: '2025-06-21',
        people: [
          {
            person: 'bruno',
            satisfaction: 0.71,
          },
          {
            person: 'iara',
            satisfaction: 0.6,
          },
          {
            person: 'teo',
            satisfaction: 0.7,
          },
        ],
        disagreement: 0.11,
      },
      {
        session: '2025-09-06-casa',
        date: '2025-09-06',
        people: [
          {
            person: 'bruno',
            satisfaction: 0.74,
          },
          {
            person: 'iara',
            satisfaction: 0.52,
          },
          {
            person: 'teo',
            satisfaction: 0.66,
          },
        ],
        disagreement: 0.22,
      },
      {
        session: '2025-11-14-casa',
        date: '2025-11-14',
        people: [
          {
            person: 'bruno',
            satisfaction: 0.8,
          },
          {
            person: 'iara',
            satisfaction: 0.64,
          },
          {
            person: 'teo',
            satisfaction: 0.74,
          },
        ],
        disagreement: 0.16,
      },
    ],
    bets: [
      {
        person: 'bruno',
        successes: 3,
        failures: 1,
        rate: 0.75,
      },
      {
        person: 'iara',
        successes: 1,
        failures: 2,
        rate: 0.3333,
      },
      {
        person: 'teo',
        successes: 2,
        failures: 0,
        rate: 1.0,
      },
    ],
    compatibility: [
      {
        people: ['bruno', 'iara'],
        shared: 2,
        agreement: 0.72,
      },
    ],
  },
  names: {
    bruno: 'Bruno',
    iara: 'Iara',
    teo: 'Teo',
  },
  covers: {},
  reviewYears: [2025],
}
