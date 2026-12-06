// What `/buscar?q=fronteira` finds on the fixture, for the page's test and
// its story.
import type { SearchAnswer } from '#/platform/catalog-search'

export const SEARCH_ANSWER: SearchAnswer = {
  query: 'fronteira',
  found: {
    query: 'fronteira',
    films: [
      {
        id: 'tt9000401',
        title: 'Frontier',
        year: 2008,
        votes: 40000,
        rating: 7.2,
        directors: ['Rui Tavares'],
        brTitle: 'Fronteira',
        originalTitle: 'Frontier',
        exact: true,
      },
      {
        id: 'tt9001903',
        title: 'Fronteira II',
        year: null,
        votes: 8000,
        rating: null,
        directors: [],
        brTitle: null,
        originalTitle: null,
        exact: false,
      },
    ],
    people: [
      {
        id: 'Q9000006',
        label: 'Lia Moura',
        links: ['director', 'cast'],
        filmCount: 2,
        knownFor: [{ id: 'tt9000601', title: 'Pequenos Milagres', year: 2019 }],
        exact: false,
      },
    ],
    genres: [],
    series: [
      {
        id: 'Q9001903',
        label: 'Trilogia da Fronteira',
        links: ['series'],
        filmCount: 1,
        knownFor: [{ id: 'tt9000401', title: 'Fronteira', year: 2008 }],
        exact: false,
      },
    ],
    shows: [],
  },
}
