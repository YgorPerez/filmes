import { PADRAO } from '@filmes/finder/subtitle-appearance'
import type {
  SubtitleAppearance,
  FilmDetails,
  FilmPage,
  FilmPageViewer,
  ListsWithFilm,
  NamePage,
} from '@filmes/engine'
import type { TitleCard } from '@filmes/finder/title-card'
import farol from '../fixture-posters/tt9000101.svg?url'
import farolBackdrop from '../fixture-posters/tt9000101-backdrop.svg?url'
import milagres from '../fixture-posters/tt9000601.svg?url'

// The titles of the Catálogo's screen stories (#2723): O Farol de Areia,
// the fixture's film the finder's stories show too (`story-films.ts`), its
// director's page, a Série de TV, and the cards of a row. Made up, with the
// fixture's posters; the rest of each row are real titles without one.

/** A row of title cards: the fixture's two posters, then real titles. */
export const SAMPLE_CARDS: readonly TitleCard[] = [
  {
    id: 'tt9000101',
    title: 'O Farol de Areia',
    year: 2012,
    runtimeMinutes: 104,
    poster: farol,
    imdbRating: 7.6,
    predicted: { value: 8.4, confidence: 0.72 },
  },
  {
    id: 'tt9000601',
    title: 'Milagres de Domingo',
    year: 2019,
    runtimeMinutes: 96,
    poster: milagres,
    imdbRating: 7.1,
    progress: 0.4,
  },
  {
    id: 'tt0317248',
    title: 'Cidade de Deus',
    year: 2002,
    runtimeMinutes: 130,
    imdbRating: 8.6,
    seen: 9,
  },
  {
    id: 'tt0140888',
    title: 'Central do Brasil',
    year: 1998,
    runtimeMinutes: 113,
    imdbRating: 8,
  },
  {
    id: 'tt14961016',
    title: 'Ainda Estou Aqui',
    year: 2024,
    runtimeMinutes: 137,
    imdbRating: 8.2,
    predicted: { value: 7.9, confidence: 0.55 },
  },
  {
    id: 'tt0455944',
    title: 'O Auto da Compadecida',
    year: 2000,
    runtimeMinutes: 104,
    imdbRating: 8.6,
  },
]

const entity = (id: string, name: string) => ({ id, name })

const DETAILS: FilmDetails = {
  id: 'tt9000101',
  runtime: '1h44',
  countries: [entity('Q155', 'Brasil')],
  originalLanguages: [{ ...entity('Q5146', 'português'), code: 'pt' }],
  studios: [entity('Q9000201', 'Maré Filmes')],
  distributors: [],
  crew: {
    director: [entity('Q9000001', 'Helena Prado')],
    writer: [entity('Q9000002', 'Rui Valença')],
    originalAuthor: [],
    cinematography: [],
    editor: [],
    music: [],
    producer: [],
    casting: [],
    productionDesigner: [],
    costumeDesigner: [],
  },
  cast: [
    { id: 'Q9000011', name: 'Marta Lume', photo: null, character: 'Ilda' },
    { id: 'Q9000012', name: 'Caio Pena', photo: null, character: 'Tomás' },
  ],
  ageRating: '12',
  ageRatingSource: 'Wikidata',
  tags: [{ tag: 'lighthouse', label: 'farol' }],
  backdrop: farolBackdrop,
  logo: null,
  attributions: [],
}

/** Bruno's reasons, as the engine writes them (`evidence/reasons.ts`), the one
 * that counts most first. */
const PONTE_AEREA = {
  id: 'tt9000604',
  title: 'Ponte Aérea (2016)',
}

export const REASONS_FOR: FilmPageViewer['reasons'] = [
  {
    picture: { kind: 'person', person: 'Q9000011', titles: [] },
    text: 'Você deu nota a 6 filmes com Marta Lume: média 8,9, 1,4 acima da sua média.',
    against: false,
    weight: 0.42,
    link: { link: 'cast', name: 'Marta Lume' },
    rated: { count: 6, mean: 8.9, difference: 1.4 },
    source: null,
    details: [
      {
        text: 'Você deu 10 a Cais (2010), também com Marta Lume.',
        source: 'letterboxd-2026-11-02.zip',
      },
      {
        text: 'Com Marta Lume no elenco, como 4 filmes a que você deu nota alta, entre eles Cais (2010), Maré Baixa (2015) e Vento Sul (2019).',
        source: 'Wikidata',
      },
    ],
  },
  {
    picture: { kind: 'titles', titles: [PONTE_AEREA] },
    text: 'Você deu 9 a Ponte Aérea (2016); das 1.204 pessoas que deram 8 ou mais a ele, 64% fizeram o mesmo com este.',
    against: false,
    weight: 0.3,
    link: null,
    rated: null,
    source: 'MovieLens',
    details: [],
  },
  {
    picture: { kind: 'person', person: 'Q9000012', titles: [] },
    text: 'Você disse "amo o Caio Pena"; com Caio Pena no elenco.',
    against: false,
    weight: 0.28,
    link: null,
    rated: null,
    source: 'filmes',
    details: [],
  },
]

/** The ones past the first three. */
export const MORE_REASONS: FilmPageViewer['reasons'] = [
  {
    picture: { kind: 'people' },
    text: '23 pessoas de gosto parecido deram 8,6 em média a este título.',
    against: false,
    weight: 0.2,
    link: null,
    rated: null,
    source: 'MovieLens',
    details: [],
  },
  {
    // TMDB has no photo of her: the title she rated stands in.
    picture: {
      kind: 'person',
      person: 'Q9000015',
      titles: [{ id: 'tt9000606', title: 'Vento Sul (2019)' }],
    },
    text: 'Você deu 8 a Vento Sul (2019), também com Ana Serra.',
    against: false,
    weight: 0.1,
    link: { link: 'cast', name: 'Ana Serra' },
    rated: null,
    source: 'Wikidata',
    details: [],
  },
]

export const REASONS_AGAINST: FilmPageViewer['reasons'] = [
  {
    picture: {
      kind: 'titles',
      titles: [
        { id: 'tt9000602', title: 'Faróis do Norte 2 (2011)' },
        { id: 'tt9000603', title: 'Faróis do Norte (2009)' },
        { id: 'tt9000605', title: 'Faróis do Norte 3 (2013)' },
      ],
    },
    text: 'Você deu nota a 2 filmes da série Faróis do Norte: média 3,0, 4,5 abaixo da sua média.',
    against: true,
    weight: 0.5,
    link: { link: 'series', name: 'Faróis do Norte' },
    rated: { count: 2, mean: 3, difference: -4.5 },
    source: 'Wikidata',
    details: [],
  },
]

/** O Farol de Areia's page as Bruno sees it: his Nota prevista and why. */
export const FILM_PAGE: FilmPage = {
  id: 'tt9000101',
  kind: 'film',
  endYear: null,
  seasons: [],
  title: 'O Farol de Areia',
  originalTitle: null,
  year: 2012,
  runtime: 104,
  duration: '1h44',
  imdbUrl: 'https://www.imdb.com/title/tt9000101/',
  imdbRating: 7.6,
  imdbRatingText: '7,6',
  votes: 45200,
  votesText: '45 mil',
  genres: ['Drama', 'Mistério'],
  directors: [entity('Q9000001', 'Helena Prado')],
  writers: [entity('Q9000002', 'Rui Valença')],
  cast: [entity('Q9000011', 'Marta Lume'), entity('Q9000012', 'Caio Pena')],
  series: [],
  tmdbCollection: null,
  otherRelease: null,
  awards: [
    {
      id: 'Q9000901',
      name: 'Grande Prêmio do Cinema Brasileiro',
      won: false,
      text: 'indicado ao Grande Prêmio do Cinema Brasileiro',
    },
  ],
  curatedLists: [],
  poster: farol,
  synopsis:
    'Numa praia do litoral cearense, a faroleira Ilda percebe que a luz do farol apaga sempre na mesma hora, e só ela parece notar.',
  synopsisLanguage: 'pt',
  trailer: null,
  details: DETAILS,
  critics: [
    { source: 'Rotten Tomatoes', score: 91, text: '91% no Rotten Tomatoes' },
  ],
  attributions: [],
  viewer: {
    person: 'bruno',
    rating: null,
    seen: null,
    seenElsewhere: [],
    watchlist: { date: '2026-11-02', source: 'filmes' },
    vetoes: [],
    statements: [],
    predicted: { value: 8.4, text: '8,4', raters: 12, confidence: 0.72 },
    lines: [
      {
        text: 'dirigido por Helena Prado, como 2 filmes a que você deu nota alta',
        source: 'Wikidata',
        against: false,
      },
    ],
    topLine:
      'dirigido por Helena Prado, como 2 filmes a que você deu nota alta',
    reasons: REASONS_FOR,
    progress: null,
    showState: null,
  },
}

/** A Série de TV's page: its two seasons, Bruno past the first episode. */
export const SHOW_PAGE: FilmPage = {
  ...FILM_PAGE,
  id: 'tt9000701',
  kind: 'show',
  title: 'Vila Serena',
  year: 2021,
  endYear: null,
  runtime: 45,
  duration: '45 min',
  imdbUrl: 'https://www.imdb.com/title/tt9000701/',
  poster: null,
  synopsis:
    'Numa vila de pescadores, uma médica recém-chegada descobre que todos guardam o mesmo segredo.',
  details: { ...DETAILS, id: 'tt9000701', backdrop: null },
  seasons: [1, 2].map((season) => ({
    number: season,
    episodes: [1, 2, 3].map((number) => ({
      episode: `tt90007${season}${number}`,
      season,
      number,
      code: `T${season}E${number}`,
      title: `Episódio ${number}`,
      year: 2020 + season,
      runtime: 45,
    })),
  })),
  viewer: {
    ...FILM_PAGE.viewer!,
    predicted: null,
    lines: [],
    reasons: [],
    progress: {
      watched: ['tt9000711'],
      last: 'T1E1',
      next: {
        episode: 'tt9000712',
        season: 1,
        number: 2,
        code: 'T1E2',
        title: 'Episódio 2',
      },
    },
  },
}

/** A Série de TV of long Temporadas (#3474): the first in three Faixas de
 * episódios, with her next Episódio halfway the second, and one of 100, the
 * most without them. */
export const LONG_SHOW: FilmPage = {
  ...SHOW_PAGE,
  id: 'tt9000702',
  title: 'Mil Marés',
  seasons: [250, 100].map((length, at) => ({
    number: at + 1,
    episodes: Array.from({ length }, (_, i) => ({
      episode: `tt9${at + 1}${String(i + 1).padStart(5, '0')}`,
      season: at + 1,
      number: i + 1,
      code: `T${at + 1}E${i + 1}`,
      title: `Maré ${i + 1}`,
      year: 2001,
      runtime: 24,
    })),
  })),
  viewer: {
    ...SHOW_PAGE.viewer!,
    progress: {
      watched: ['tt9100149'],
      last: 'T1E149',
      next: {
        episode: 'tt9100150',
        season: 1,
        number: 150,
        code: 'T1E150',
        title: 'Maré 150',
      },
    },
  },
}

/** An anime whose Temporadas the anime sites split (#4189): its Episódios
 * count from the first to the last. */
export const ANIME_SHOW: FilmPage = {
  ...SHOW_PAGE,
  anime: true,
  id: 'tt9000703',
  title: 'Guardas do Farol',
  seasons: [12, 14, 10].map((length, at, sizes) => ({
    number: at + 1,
    episodes: Array.from({ length }, (_, i) => ({
      episode: `tt8${at + 1}${String(i + 1).padStart(5, '0')}`,
      season: at + 1,
      number: i + 1,
      code: `T${at + 1}E${i + 1}`,
      title: `Vigia ${i + 1}`,
      year: 2019 + at,
      runtime: 24,
      absolute: sizes.slice(0, at).reduce((sum, n) => sum + n, i + 1),
    })),
  })),
  viewer: {
    ...SHOW_PAGE.viewer!,
    progress: {
      watched: Array.from(
        { length: 12 },
        (_, i) => `tt81${String(i + 1).padStart(5, '0')}`,
      ).concat('tt8200001', 'tt8200002'),
      last: 'T2E2',
      next: {
        episode: 'tt8200003',
        season: 2,
        number: 3,
        code: 'T2E3',
        title: 'Vigia 3',
      },
    },
  },
}

const PROFILE = {
  audioLanguages: ['pt-BR', 'en'],
  onlyAudioLanguages: false,
  onlySubtitleLanguages: false,
  preferredAudioLanguage: 'pt-BR',
  fallbackAudioLanguage: 'en',
  subtitleLanguage: 'pt-BR',
  subtitleFallbacks: [],
  autoplay: true,
  autoSkip: false,
  maxResolution: 0,
  subtitlesOnlyWhenAudioDiffers: true,
  subtitleAutosync: true,
  ...(PADRAO as SubtitleAppearance),
  subtitleSize: 'medium',
  subtitleStyle: 'yellow',
} as const

/** `page` where Bruno's Casa plays it: the film, or every episode. */
export const playable = (page: FilmPage): FilmPage => ({
  ...page,
  viewer: {
    ...page.viewer!,
    watchlist: { date: '2026-11-02', source: 'filmes' },
    ...(page.kind === 'film'
      ? {
          playbackPosition: {
            household: 'casa-do-bruno',
            position: 0,
            profile: PROFILE,
          },
        }
      : {
          episodePlayback: {
            households: Object.fromEntries(
              page.seasons.flatMap((s) =>
                s.episodes.map((e) => [
                  `${e.season}:${e.number}`,
                  'casa-do-bruno',
                ]),
              ),
            ),
            profile: PROFILE,
          },
        }),
  },
})

/** The public Listas with the title, the followed owners' first. */
export const listsWith = (
  film: string,
  title: string,
  kind: 'film' | 'show',
): ListsWithFilm => ({
  film,
  title,
  kind,
  page: 1,
  total: 2,
  more: false,
  lists: [
    {
      id: 'praia',
      title: 'Filmes de praia',
      owner: { handle: 'iara', name: 'Iara' },
      films: 18,
      ranked: false,
      followed: true,
    },
    {
      id: 'nacionais-2010',
      title: 'Os nacionais da década de 2010',
      owner: { handle: 'caio', name: 'Caio' },
      films: 40,
      ranked: true,
      followed: false,
    },
  ],
})

/** Helena Prado's page: the films she directed and wrote. */
export const NAME_PAGE: NamePage = {
  id: 'Q9000001',
  name: 'Helena Prado',
  withPeople: true,
  roles: [
    {
      role: 'director',
      films: [
        {
          id: 'tt9000601',
          title: 'Milagres de Domingo',
          originalTitle: null,
          kind: 'film',
          year: 2019,
          imdbRating: 7.1,
          imdbRatingText: '7,1',
          votes: 9800,
          votesText: '9,8 mil',
          billing: null,
          viewer: { rating: null, seen: false },
        },
        {
          id: 'tt9000101',
          title: 'O Farol de Areia',
          originalTitle: null,
          kind: 'film',
          year: 2012,
          imdbRating: 7.6,
          imdbRatingText: '7,6',
          votes: 45200,
          votesText: '45 mil',
          billing: null,
          viewer: { rating: 8, seen: true },
        },
      ],
    },
  ],
  viewer: { person: 'bruno', links: [], statements: [] },
  person: {
    photo: null,
    birthday: '1971-05-04',
    placeOfBirth: 'Fortaleza, Ceará, Brasil',
    biography: {
      text: 'Diretora e roteirista cearense, conhecida pelos filmes que se passam no litoral do Nordeste.',
      language: 'pt',
      more: false,
    },
  },
  attributions: [],
}

/** Joana Brito's page (#3913): a composer with no other role. */
export const COMPOSER_PAGE: NamePage = {
  ...NAME_PAGE,
  id: 'Q9055805',
  name: 'Joana Brito',
  roles: NAME_PAGE.roles.map(({ films }) => ({ role: 'music', films })),
  withPeople: false,
  person: null,
}

/** Helena with a long career (#3179): she directed the even years and wrote
 * every fourth one, 60 titles in all. The odd years, she acted in. */
export const LONG_NAME_PAGE: NamePage = {
  ...NAME_PAGE,
  roles: (['director', 'writer', 'cast'] as const).map((role) => ({
    role,
    films: Array.from({ length: 60 }, (_, i) => 2024 - i)
      .filter((year) =>
        role === 'cast'
          ? year % 2 === 1
          : year % (role === 'director' ? 2 : 4) === 0,
      )
      .map((year) => ({
        id: `tt900${year}`,
        title: `Verão de ${year}`,
        originalTitle: null,
        // The last ten years are of series, two of them anime.
        kind: year > 2014 ? ('show' as const) : ('film' as const),
        ...(year > 2022 && { anime: true as const }),
        year,
        imdbRating: 7.1,
        imdbRatingText: '7,1',
        votes: year === 1999 ? 90_000 : 1000,
        votesText: year === 1999 ? '90 mil' : '1 mil',
        billing: null,
        viewer: { rating: null, seen: year === 2023 },
      })),
  })),
}

/** The covers of the name's films, by id. */
export const NAME_COVERS: Readonly<Record<string, string | null>> = {
  tt9000101: farol,
  tt9000601: milagres,
}
