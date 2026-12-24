// The social screens' sample data for their Web stories (#2723): Bruno's
// friends Olga and Caio, their watches, Listas and comments, with the
// fixture posters. Made up; the shapes are the engine's and the platform's.
import type { ProfileSearchView } from '@filmes/finder/social-views'
import type { FavoritesSource, FavoriteTitle } from '@filmes/finder/favorites'
import farol from '../fixture-posters/tt9000101.svg?url'
import milagres from '../fixture-posters/tt9000601.svg?url'
import type {
  BlockedPerson,
  FilmListJson,
  HistoryItem,
  PublicCommentJson,
  PublicProfile,
  WatchedMarkPage,
} from '@filmes/engine'
import type { ProfileFavorite } from '#/platform/favorites'
import type {
  BlockWatchCard,
  FeedCard,
  HistoryCard,
  ReactionsData,
} from '#/platform/lists'

export const POSTERS: Readonly<Record<string, string | null>> = {
  tt9000101: farol,
  tt9000601: milagres,
  tt9000301: null,
}

const OLGA = { handle: 'olga', name: 'Olga' }
const CAIO = { handle: 'caio', name: 'Caio' }

/** A watch of Olga's, from the app. */
export const WATCH: HistoryItem = {
  id: 'f-olga-farol',
  film: 'tt9000101',
  title: 'O Farol de Areia',
  originalTitle: null,
  year: 2012,
  kind: 'film',
  day: '2026-11-18',
  recorded: '2026-11-18',
  source: { kind: 'app', name: '', session: null },
  rating: 9,
  text: 'A cena do farol apagando no fim ainda está comigo. Fotografia linda.',
  spoiler: false,
  rewatch: false,
  editable: false,
  visibility: 'public',
  target: 'seen:olga.tt9000101',
  facts: [],
}

const WATCHES: readonly HistoryItem[] = [
  WATCH,
  {
    ...WATCH,
    id: 'f-olga-milagres',
    film: 'tt9000601',
    title: 'Milagres de Domingo',
    year: 2019,
    day: '2026-11-10',
    recorded: '2026-11-11',
    source: { kind: 'letterboxd', name: '', session: null },
    rating: 7,
    text: null,
    target: 'seen:olga.tt9000601',
  },
  {
    ...WATCH,
    id: 'f-olga-cais',
    film: 'tt9000301',
    title: 'Cais',
    year: 2008,
    day: '2026-10-30',
    recorded: '2026-10-30',
    source: { kind: 'session', name: '', session: null },
    rating: null,
    text: null,
    rewatch: true,
    target: 'seen:olga.tt9000301',
  },
]

/** Olga's Histórico, with the posters, as a Perfil and her page list it. */
export const HISTORY: readonly HistoryCard[] = WATCHES.map((watch) => ({
  ...watch,
  poster: POSTERS[watch.film] ?? null,
}))

/** What Caio saw in one week: more films than a row holds. */
export const WEEK_WATCHES: readonly BlockWatchCard[] = (
  [
    ['tt9000101', 'O Farol de Areia', 2012, 9, farol],
    ['tt9000601', 'Milagres de Domingo', 2019, 7, milagres],
    ['tt9000301', 'Cais', 2008, null, null],
    ['tt9000401', 'A Última Sessão da Meia-Noite', 1998, 8, null],
    ['tt9000501', 'Sal', 2021, 6, farol],
    ['tt9000701', 'Quarto 12', 2015, 5, milagres],
    ['tt9000801', 'Noite sem Vento', 2003, 10, null],
  ] as const
).map(([film, title, year, rating, poster]) => ({
  ...WATCH,
  id: `f-caio-${film}`,
  film,
  title,
  year,
  rating,
  text: film === 'tt9000101' ? WATCH.text : null,
  target: `seen:caio.${film}`,
  poster,
  with: film === 'tt9000601' ? { named: [OLGA], you: true, others: 0 } : null,
}))

/** The block those films make. */
export const WEEK = {
  id: 'semana-2026-11-16',
  target: 'watches:caio.semana-2026-11-16',
  films: WEEK_WATCHES.length,
  from: '2026-11-16',
  to: '2026-11-19',
  source: null,
}

/** The Feed's cards: a watch, two blocks, a Lista and a Sessão. */
export const SAMPLE_FEED: readonly FeedCard[] = [
  {
    kind: 'watch',
    at: '2026-11-18',
    person: OLGA,
    watch: WATCH,
    target: WATCH.target,
    poster: farol,
    counts: { hearts: 3, comments: 1, hearted: true },
  },
  {
    kind: 'block',
    at: '2026-11-18',
    person: CAIO,
    ...WEEK,
    watches: WEEK_WATCHES.slice(0, 5),
    poster: farol,
    counts: { hearts: 1, comments: 2, hearted: false },
  },
  {
    kind: 'block',
    at: '2026-11-17',
    person: OLGA,
    ...WEEK,
    id: 'import-letterboxd-2026-11-17',
    target: 'watches:olga.import-letterboxd-2026-11-17',
    films: 3,
    from: '2023-03-12',
    to: '2024-01-02',
    source: 'letterboxd',
    watches: WEEK_WATCHES.slice(0, 3),
    poster: farol,
    counts: { hearts: 0, comments: 0, hearted: false },
  },
  {
    kind: 'list',
    at: '2026-11-15',
    person: CAIO,
    list: {
      id: 'lista-domingo',
      title: 'Para um domingo chuvoso',
      description: 'Filmes que pedem cobertor.',
      ranked: false,
      created: true,
      films: 3,
      preview: [
        {
          film: 'tt9000601',
          title: 'Milagres de Domingo',
          year: 2019,
          poster: milagres,
        },
        { film: 'tt9000301', title: 'Cais', year: 2008, poster: null },
        {
          film: 'tt9000101',
          title: 'O Farol de Areia',
          year: 2012,
          poster: farol,
        },
      ],
    },
    target: 'list:lista-domingo',
    poster: milagres,
    counts: { hearts: 1, comments: 0, hearted: false },
  },
  {
    kind: 'session',
    at: '2026-11-08',
    person: CAIO,
    watch: { ...WATCHES[2]!, target: 'seen:caio.tt9000301' },
    with: { named: [OLGA], you: true, others: 1 },
    target: 'seen:caio.tt9000301',
    poster: null,
    counts: { hearts: 0, comments: 2, hearted: false },
  },
]

export const PEOPLE_FOUND: ProfileSearchView = {
  query: 'ol',
  results: [
    { handle: 'olga', name: 'Olga', following: true },
    { handle: 'olivia', name: 'Olívia', following: false },
  ],
  suggestions: [],
}

export const PEOPLE_SUGGESTED: ProfileSearchView = {
  query: '',
  results: [],
  suggestions: [
    { handle: 'caio', name: 'Caio', sessions: 4, household: true },
    { handle: 'dora', name: 'Dora', sessions: 1, household: false },
  ],
  follows: 2,
}

export const BLOCKED: readonly BlockedPerson[] = [
  { handle: 'zeca', name: 'Zeca', since: '2026-09-02' },
]

/** Olga's Perfil, as Bruno sees it. */
export const SAMPLE_PROFILE: PublicProfile = {
  handle: 'olga',
  name: 'Olga',
  memberSince: '2025-03-14',
  public: true,
  counts: {
    lists: 2,
    followers: 12,
    following: 8,
    watched: 214,
    history: 231,
    shows: 6,
  },
  favorites: [
    { film: 'tt9000101', kind: 'film', title: 'O Farol de Areia', year: 2012 },
    {
      film: 'tt9000601',
      kind: 'film',
      title: 'Milagres de Domingo',
      year: 2019,
    },
  ],
}

export const FAVORITES: readonly ProfileFavorite[] =
  SAMPLE_PROFILE.favorites.map((favorite) => ({
    ...favorite,
    poster: POSTERS[favorite.film] ?? null,
  }))

/** What Bruno picks his Favoritos from (#3197), by `source`: what Caio saw, and a series. */
export const favoriteSource = (
  source: 'ratings' | 'votes' = 'ratings',
): FavoritesSource => {
  const titles: FavoriteTitle[] = [
    ...FAVORITES,
    {
      film: 'tt9000711',
      kind: 'show',
      title: 'Vila Serena',
      year: 2021,
      poster: milagres,
    },
    ...WEEK_WATCHES.slice(2).map(({ film, title, year, poster }) => ({
      film,
      kind: 'film' as const,
      title,
      year,
      poster,
    })),
  ]
  return {
    choices: async ({ query }) => ({
      source: query ? 'search' : source,
      titles: titles.filter(({ title }) => title.includes(query ?? '')),
      next: null,
    }),
    save: async () => undefined,
  }
}

/** A Lista of Olga's. */
export const LIST: FilmListJson = {
  id: 'lista-faroes',
  owner: 'olga',
  title: 'Faróis, praias e despedidas',
  description: 'O mar como personagem.',
  ranked: true,
  visibility: 'public',
  createdOn: '2026-06-01',
  editedOn: '2026-11-02',
  clonedFrom: null,
  items: [
    {
      film: 'tt9000101',
      title: 'O Farol de Areia',
      kind: 'film',
      year: 2012,
      note: 'O primeiro, sempre.',
    },
    { film: 'tt9000301', title: 'Cais', kind: 'film', year: 2008, note: null },
    {
      film: 'tt9000601',
      title: 'Milagres de Domingo',
      kind: 'show',
      anime: true,
      year: 2019,
      note: null,
    },
  ],
}

/** Bruno's own Listas. */
export const MY_LISTS: readonly FilmListJson[] = [
  { ...LIST, id: 'lista-bruno', owner: 'bruno', title: 'Para ver com a Iara' },
  {
    ...LIST,
    id: 'lista-bruno-2',
    owner: 'bruno',
    title: 'Rever um dia',
    description: null,
    ranked: false,
    visibility: 'private',
    items: LIST.items.slice(0, 1),
  },
]

const COMMENT: PublicCommentJson = {
  id: 'c1',
  target: 'seen:olga.tt9000101',
  author: 'caio',
  name: 'Caio',
  text: 'Concordo! Vi no cinema e saí em silêncio.',
  written: '2026-11-19',
  edited: null,
}

/** The Curtidas and comments under an item, as Bruno sees them. */
export const SAMPLE_REACTIONS: ReactionsData = {
  target: 'seen:olga.tt9000101',
  owner: 'olga',
  viewer: 'bruno',
  hearts: 3,
  hearted: false,
  total: 1,
  comments: [COMMENT],
  more: false,
}

/** Olga's "Já viu" of O Farol de Areia. */
export const WATCHED_MARK: WatchedMarkPage = {
  film: 'tt9000101',
  title: 'O Farol de Areia',
  year: 2012,
  kind: 'film',
  rating: 9,
  recorded: '2026-11-18',
  nights: ['2026-08-21'],
  handle: 'olga',
  name: 'Olga',
  target: 'seen:olga.tt9000101',
  hearts: 3,
  comments: 1,
  hearted: false,
}

/** Who follows Olga, and whom she follows. */
export const FOLLOWS = {
  total: 3,
  more: false,
  people: [
    { handle: 'bruno', name: 'Bruno', since: '2026-04-02' },
    { handle: 'caio', name: 'Caio', since: '2026-03-20' },
    { handle: 'dora', name: 'Dora', since: '2025-12-01' },
  ],
} as const
