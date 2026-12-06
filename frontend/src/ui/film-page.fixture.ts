import type { FilmPage } from '@filmes/engine'

// A film page (#472) as the engine gives it, for the stories.

export const FILM_PAGE_SAMPLE: FilmPage = {
  id: 'tt9016502',
  title: 'Cais 2',
  originalTitle: 'Pier 2',
  year: 2012,
  runtime: 105,
  duration: '1h45',
  imdbUrl: 'https://www.imdb.com/title/tt9016502/',
  imdbRating: 7.6,
  imdbRatingText: '7,6',
  votes: 81000,
  votesText: '81 mil',
  genres: ['Drama', 'Policial'],
  directors: [{ id: 'Q9000001', name: 'Helena Prado' }],
  writers: [
    { id: 'Q9001901', name: 'Ana Ruiz' },
    { id: 'Q9001902', name: 'Rita Lobo' },
  ],
  cast: [
    { id: 'Q9001803', name: 'Davi Couto' },
    { id: 'Q9005501', name: 'Duda Alves' },
  ],
  series: [
    {
      id: 'Q9016501',
      name: 'Trilogia do Cais',
      films: [
        { id: 'tt9016501', title: 'Cais', year: 2010, current: false },
        { id: 'tt9016502', title: 'Cais 2', year: 2012, current: true },
        { id: 'tt9016503', title: 'Cais 3', year: 2014, current: false },
      ],
    },
  ],
  awards: ['indicado ao Urso de Ouro'],
  curatedLists: ['na Criterion Collection'],
  poster: null,
  synopsis:
    'Dez anos depois, a estivadora Lúcia volta ao porto onde o irmão sumiu e descobre que a cidade inteira guardou o segredo.',
  synopsisLanguage: 'pt',
  trailer: 'https://www.youtube.com/watch?v=exemplo',
  attributions: [],
  viewer: {
    person: 'bruno',
    rating: null,
    seen: null,
    watchlist: { date: '2026-10-01', source: 'Letterboxd do Bruno' },
    vetoes: [],
    statements: [],
    predicted: { value: 8.84, text: '8,8', raters: 3 },
    lines: [
      {
        strength: 'strong',
        text: 'deu 9 de 10 a Cais (2010), da mesma série',
        source: 'Letterboxd do Bruno',
        against: false,
      },
      {
        strength: 'moderate',
        text: 'está na lista do Letterboxd',
        source: 'Letterboxd do Bruno',
        against: false,
      },
    ],
  },
}

/** The same film, rated and seen by the viewer. */
export const FILM_PAGE_RATED: FilmPage = {
  ...FILM_PAGE_SAMPLE,
  viewer: {
    person: 'bruno',
    rating: {
      id: 'vistos:4a1c9e2b7d30',
      value: 10,
      text: '10',
      date: '2025-06-01',
      source: 'Letterboxd do Bruno',
    },
    seen: { date: '2025-06-01', source: 'Letterboxd do Bruno' },
    watchlist: null,
    vetoes: [
      {
        id: 'vetos:9b2e41f07c55',
        text: 'nunca vê terror',
        target: 'Terror',
        onFilm: false,
      },
    ],
    statements: [
      {
        id: 'declarados:5e7a10c3d9f2',
        text: 'odiei o final',
        date: '2026-11-02',
        source: 'conversa',
      },
    ],
    predicted: null,
    lines: [
      {
        strength: 'strong',
        text: 'já viu',
        source: 'Letterboxd do Bruno',
        against: true,
      },
    ],
  },
}

/** The same film, vetoed by the viewer ("nunca mais", #473): seen and
 * marked to rewatch. */
export const FILM_PAGE_VETOED: FilmPage = {
  ...FILM_PAGE_SAMPLE,
  viewer: {
    ...FILM_PAGE_SAMPLE.viewer!,
    seen: { date: '2026-11-20', source: 'página do filme' },
    watchlist: null,
    vetoes: [
      {
        id: 'vetos:c0ffee123456',
        text: 'nunca mais',
        target: 'Cais 2',
        onFilm: true,
      },
    ],
    statements: [
      {
        id: 'declarados:abcdef012345',
        text: 'já vi, mas reveria',
        date: '2026-11-20',
        source: 'página do filme',
      },
    ],
  },
}
