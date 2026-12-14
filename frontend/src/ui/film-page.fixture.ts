import type { FilmDetails, FilmPage } from '@filmes/engine'
import backdrop from './fixture-posters/backdrop-tt9016502.svg?url'
import { EMPTY_DETAILS } from './film-details.fixture'

// A film page (#472) as the engine gives it, for the stories; its Ficha
// técnica and critics' score from the map #453 (#570).

const entity = (id: string, name: string) => ({ id, name })

/** The Ficha técnica of Cais 2, without a backdrop. */
const DETAILS: FilmDetails = {
  ...EMPTY_DETAILS,
  id: 'tt9016502',
  runtime: '1h45',
  countries: [entity('Q155', 'Brasil')],
  originalLanguages: [entity('Q750553', 'português brasileiro')],
  crew: {
    director: [entity('Q9000001', 'Helena Prado')],
    writer: [entity('Q9001901', 'Ana Ruiz'), entity('Q9001902', 'Rita Lobo')],
    cinematography: [],
    producer: [],
    music: [],
  },
  cast: [
    { id: 'Q9001803', name: 'Davi Couto', photo: null, character: 'Lúcia' },
    { id: 'Q9005501', name: 'Duda Alves', photo: null, character: null },
  ],
  ageRating: '14',
  ageRatingSource: 'Wikidata',
}

export const FILM_PAGE_SAMPLE: FilmPage = {
  id: 'tt9016502',
  kind: 'film',
  endYear: null,
  seasons: [],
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
  tmdbCollection: null,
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
  details: DETAILS,
  critics: ['93% no Rotten Tomatoes', 'nota 81 no Metacritic'],
  attributions: [],
  viewer: {
    person: 'bruno',
    rating: null,
    seen: null,
    watchlist: { date: '2026-10-01', source: 'Letterboxd do Bruno' },
    vetoes: [],
    statements: [],
    predicted: { value: 8.84, text: '8,8', raters: 3, confidence: 0.84 },
    progress: null,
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

/** The same film, rated and seen by the viewer, with what she said of it
 * and the tags and the review her Letterboxd brought (#930). */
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
      watch: null,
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
        kind: 'said',
        reaction: 'dislike',
      },
      {
        id: 'letterboxd:1f2e3d4c5b6a',
        text: 'Lindo, triste e lento. Vi duas vezes, "de novo".',
        date: '2025-06-01',
        source: 'Letterboxd do Bruno',
        kind: 'review',
        reaction: null,
      },
      {
        id: 'letterboxd:a6b5c4d3e2f1',
        text: 'cinema',
        date: '2025-06-01',
        source: 'Letterboxd do Bruno',
        kind: 'tag',
        reaction: null,
      },
      {
        id: 'letterboxd:0a1b2c3d4e5f',
        text: 'chuva',
        date: '2025-06-01',
        source: 'Letterboxd do Bruno',
        kind: 'tag',
        reaction: null,
      },
    ],
    predicted: null,
    progress: null,
    lines: [
      {
        strength: 'strong',
        text: 'deu 9 de 10 a Cais (2010), da mesma série',
        source: 'Letterboxd do Bruno',
        against: false,
      },
      {
        strength: 'moderate',
        text: 'deu 8 de 10 a Quermesse (2014), também com Helena Prado',
        source: 'Feedback da Sessão 2026-11-28, repassado pelo Dono',
        against: false,
      },
    ],
  },
}

/** The same film with TMDB's backdrop behind the header. */
export const FILM_PAGE_BACKDROP: FilmPage = {
  ...FILM_PAGE_SAMPLE,
  details: { ...DETAILS, backdrop },
}

const episode = (
  episode: string,
  season: number,
  number: number,
  title: string,
  year: number,
  runtime: number | null,
) => ({
  episode,
  season,
  number,
  code: `T${season}E${number}`,
  title,
  year,
  runtime,
})

/** A Série de TV's page (#529): Estação Norte, which the viewer watched up
 * to T1E2. */
export const SHOW_PAGE_SAMPLE: FilmPage = {
  ...FILM_PAGE_SAMPLE,
  id: 'tt9050703',
  kind: 'show',
  title: 'Estação Norte',
  originalTitle: null,
  year: 2015,
  endYear: null,
  runtime: 30,
  duration: '30min',
  series: [],
  tmdbCollection: null,
  awards: [],
  curatedLists: [],
  critics: [],
  details: { ...DETAILS, id: 'tt9050703', runtime: '30min' },
  synopsis:
    'Numa estação de trem no fim da linha, quatro funcionários esperam um trem que nunca chega.',
  seasons: [
    {
      number: 1,
      episodes: [
        episode('tt9050731', 1, 1, 'Plataforma 1', 2015, 29),
        episode('tt9050732', 1, 2, 'Plataforma 2', 2015, 31),
      ],
    },
    {
      number: 2,
      episodes: [episode('tt9050733', 2, 1, 'Linha Nova', 2017, null)],
    },
  ],
  viewer: {
    ...FILM_PAGE_SAMPLE.viewer!,
    person: 'vera',
    watchlist: null,
    seen: { date: '2026-10-03', source: 'conversa com o Dono' },
    progress: {
      watched: ['tt9050731', 'tt9050732'],
      last: 'T1E2',
      next: {
        episode: 'tt9050733',
        season: 2,
        number: 1,
        code: 'T2E1',
        title: 'Linha Nova',
      },
    },
  },
}

/** The same show, over: Vila Serena ended in 2022 and she saw it all. */
export const SHOW_PAGE_FINISHED: FilmPage = {
  ...SHOW_PAGE_SAMPLE,
  endYear: 2022,
  viewer: {
    ...SHOW_PAGE_SAMPLE.viewer!,
    progress: {
      watched: ['tt9050731', 'tt9050732', 'tt9050733'],
      last: 'T2E1',
      next: null,
    },
  },
}

/** The same show with no episode in the Catálogo (#1042): an IMDb dump
 * without `title.episode`. She saw nothing, so nothing is "next". */
export const SHOW_PAGE_NO_EPISODES: FilmPage = {
  ...SHOW_PAGE_SAMPLE,
  seasons: [],
  viewer: {
    ...SHOW_PAGE_SAMPLE.viewer!,
    progress: { watched: [], last: null, next: null },
  },
}

/** The same film, rated 2 and with nothing said of it (#1542): under the
 * Nota, "Quer dizer por quê?" opens, with "Nunca mais quer ver?". */
export const FILM_PAGE_RATED_LOW: FilmPage = {
  ...FILM_PAGE_RATED,
  viewer: {
    ...FILM_PAGE_RATED.viewer!,
    rating: { ...FILM_PAGE_RATED.viewer!.rating!, value: 2, text: '2' },
    vetoes: [],
    statements: [],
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
        kind: 'said',
        reaction: null,
      },
    ],
  },
}

/** A film she has not met (#970): on no list of hers, nothing seen. */
export const FILM_PAGE_UNSEEN: FilmPage = {
  ...FILM_PAGE_SAMPLE,
  viewer: { ...FILM_PAGE_SAMPLE.viewer!, watchlist: null },
}

/** A film she put on her Lista do filmes (#970), which the page takes
 * off. */
export const FILM_PAGE_ON_MY_LIST: FilmPage = {
  ...FILM_PAGE_SAMPLE,
  viewer: {
    ...FILM_PAGE_SAMPLE.viewer!,
    watchlist: { date: '2026-11-19', source: 'filmes' },
  },
}

/** A viewer with 9 lines (#1086): the strongest 5 show, 4 fold, one of
 * them against the film. */
export const FILM_PAGE_MANY_LINES: FilmPage = {
  ...FILM_PAGE_SAMPLE,
  viewer: {
    ...FILM_PAGE_SAMPLE.viewer!,
    lines: [
      {
        strength: 'strong',
        text: 'dirigido por Helena Prado, como 6 filmes a que deu nota alta, entre eles O Farol de Areia (2012), Maré Baixa (2015) e Cidade de Vidro (2018)',
        source: 'Wikidata',
        against: false,
      },
      {
        strength: 'strong',
        text: 'deu 10 de 10 a Cais (2010), da mesma série',
        source: 'Letterboxd do Bruno',
        against: false,
      },
      {
        strength: 'moderate',
        text: 'escrito por Leo Matos, como 3 filmes a que deu nota alta: Maré Baixa (2015), Poeira (2019) e Cais (2010)',
        source: 'Wikidata',
        against: false,
      },
      {
        strength: 'moderate',
        text: 'está na lista do Letterboxd',
        source: 'Letterboxd do Bruno',
        against: false,
      },
      {
        strength: 'strong',
        text: 'deu 5 de 10 a Tenet (2020), também de Helena Prado',
        source: 'Letterboxd do Bruno',
        against: true,
      },
      {
        strength: 'weak',
        text: 'dos gêneros drama, crime e noir, como filmes a que deu nota alta: O Farol de Areia (2012), Maré Baixa (2015) e Cidade de Vidro (2018)',
        source: 'Wikidata',
        against: false,
      },
      {
        strength: 'weak',
        text: 'com fotografia de Rui Teles, como 2 filmes a que deu nota alta: Poeira (2019) e Cais (2010)',
        source: 'Wikidata',
        against: false,
      },
      {
        strength: 'weak',
        text: 'com Ana Brito no elenco, como 2 filmes a que deu nota alta: Cais (2010) e Maré Baixa (2015)',
        source: 'Wikidata',
        against: false,
      },
      {
        strength: 'weak',
        text: 'produzido por Caio Reis, como 2 filmes a que deu nota alta: Poeira (2019) e Cidade de Vidro (2018)',
        source: 'Wikidata',
        against: false,
      },
    ],
  },
}

/** Rated on the page (#1742): her watch, with the day, what she thought
 * with a spoiler and "só eu", is hers to change under the Nota. */
export const FILM_PAGE_RATED_HERE: FilmPage = {
  ...FILM_PAGE_RATED,
  viewer: {
    ...FILM_PAGE_RATED.viewer!,
    rating: {
      id: 'vistos:4a1c9e2b7d30',
      value: 9,
      text: '9',
      date: '2026-11-20',
      source: 'página do filme',
      watch: {
        watched: '2026-11-15',
        text: 'O farol aceso no fim me pegou.',
        spoiler: true,
        private: true,
        rewatch: false,
      },
    },
    seen: { date: '2026-11-20', source: 'página do filme' },
  },
}
