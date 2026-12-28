// Ana's Você and Amigos for the screen stories (#2723): her Conta read
// from memory through the real `personalClient`, and the TV client's reads
// of the same Perfil, Gosto and Estatísticas, with no server.
import { STATS_KIND_PARAM, type StatsKind, statsKindOf } from './stats-kind'
import farol from '../../frontend/src/ui/fixture-posters/tt9000101.svg?url'
import milagres from '../../frontend/src/ui/fixture-posters/tt9000601.svg?url'
import {
  FEW_TITLES,
  MANY_TITLES,
  NO_TITLES,
} from '../../frontend/src/ui/screens/stats-opening-samples.fixture'
import { diaryEntries } from './story-diary'
import { QR } from './story-qr'
import type {
  finderClient,
  Profile,
  TasteItem,
  TasteView,
  TvProfile,
} from './client'
import type {
  FavoriteChoicesPage,
  FavoritesSource,
  FavoriteTitle,
} from './favorites'
import type { FriendInviteView } from './friend-invite'
import { personalClient, type PersonalClient } from './personal'
import type {
  HouseholdReview,
  HouseholdStats,
  PersonalReview,
  PersonalStats,
} from './personal-stats'
import { ofKinds } from './kind-choices'
import type { SitePath } from './site-pages'
import type { CompareSideValues } from './stats-compare'
import type { GroupValues } from './stats-group'
import type { StatsPerson } from './stats-page'
import type { ReviewValues } from './stats-review'
import { statsAskOf, type StatsAsk, type StatsOpening } from './stats-reads'
import type {
  FeedView,
  HistoryView,
  HistoryWatchView,
  ListJsonView,
  ListView,
  ProfileSearchView,
  ProfileView,
  WriteupsView,
} from './social-views'

/** The app's address in the stories: nothing is read from it. */
export const ORIGIN = 'https://finder.temestudo.cloud'

/** Ana, the profile the menu and her pages are of, with her initial and
 * no Avatar, so nothing is fetched. */
export const ANA: Pick<Profile, 'person' | 'name'> = {
  person: 'ana',
  name: 'Ana',
}

/** The Casa's profiles, as Perfil (accounts) lists them. */
export const PROFILES: readonly Pick<Profile, 'person' | 'name'>[] = [
  { person: 'iara', name: 'Iara' },
  { person: 'teo', name: 'Teo' },
  { person: 'vovo-lucia', name: 'Vó Lúcia' },
]

const watch = (
  id: string,
  title: string,
  year: number,
  day: string | null,
  rating: number | null,
  more: Partial<HistoryWatchView> = {},
): HistoryWatchView => ({
  id: 'fato-' + id,
  film: id,
  title,
  ...(id === 'tt9000101' && { secondTitle: 'Suna no Tōdai' }),
  year,
  kind: 'film',
  day,
  source: { kind: 'app' },
  rating,
  text: null,
  spoiler: false,
  rewatch: false,
  target: 'watch:' + id,
  editable: true,
  visibility: 'public',
  poster: null,
  ...more,
})

const HISTORY: HistoryView = {
  series: [
    {
      show: 'tt9000701',
      title: 'Vila Serena',
      rating: 8,
      derived: true,
      seasons: [
        {
          season: 2,
          episodes: [
            {
              episode: 'tt9000711',
              code: 'T2:E4',
              title: 'A feira',
              source: 'Finder',
              editable: true,
              date: '2026-11-18',
              rating: 8,
            },
            {
              episode: 'tt9000712',
              code: 'T2:E3',
              title: 'O poço',
              source: 'Finder',
              editable: true,
              date: '2026-11-17',
              rating: null,
            },
          ],
        },
      ],
    },
  ],
  items: [],
  total: 1010,
  counts: { films: 731, viewings: 1010, shows: 4 },
  next: null,
}

/** Years of entries, the last ones without a day. */
const ENTRIES = diaryEntries(1000, 10).map((entry, i) => ({
  ...entry,
  ...(i % 5 > 2 && { kind: 'show' as const }),
  ...(i % 5 === 4 && { anime: true as const }),
}))

/** A page of the Diário under its kinds (#3189), whose cursor is the place
 * of its first entry. */
function diaryPage(query: Record<string, unknown>): HistoryView {
  const from = Number(query.antes ?? 0)
  const next = from + 60
  const entries = ofKinds(ENTRIES, query)
  return {
    ...HISTORY,
    total: entries.length,
    kinds: ['film', 'show', 'anime'],
    items: entries.slice(from, next),
    next: next < entries.length ? String(next) : null,
    ...(from > 0 && { series: undefined }),
  }
}

const LISTS: ListJsonView[] = [
  {
    id: 'a1b2c3d4e5',
    owner: 'ana',
    title: 'Para ver com a vó',
    description: 'Filmes leves para um domingo à tarde.',
    ranked: false,
    visibility: 'public',
    editedOn: '2026-11-10',
    items: [
      {
        film: 'tt9000601',
        title: 'Milagres de Domingo',
        secondTitle: 'Sunday Miracles',
        year: 2019,
        note: 'Ela pediu este.',
      },
      { film: 'tt9000301', title: 'Cais', year: 2008, note: null },
      {
        film: 'tt9271302',
        title: 'Pequenos Espíritos',
        year: 2021,
        note: null,
        kind: 'show',
        anime: true,
      },
    ],
  },
  {
    id: 'f6e5d4c3b2',
    owner: 'ana',
    title: 'Meus faróis',
    description: null,
    ranked: true,
    visibility: 'private',
    editedOn: '2026-09-02',
    items: [
      {
        film: 'tt9000101',
        title: 'O Farol de Areia',
        year: 2012,
        note: null,
      },
    ],
  },
]

const PROFILE: ProfileView = {
  profile: {
    handle: 'ana',
    name: 'Ana',
    memberSince: '2026-03-14',
    public: true,
    showHistory: true,
    counts: {
      lists: 2,
      followers: 3,
      following: 5,
      watched: 31,
      history: 42,
      shows: 4,
    },
  },
  lists: LISTS,
  listCovers: { tt9000601: milagres, tt9000301: null, tt9000101: farol },
  favorites: [
    {
      film: 'tt9000101',
      kind: 'film',
      title: 'O Farol de Areia',
      secondTitle: 'Suna no Tōdai',
      year: 2012,
      poster: farol,
    },
    {
      film: 'tt9000601',
      kind: 'film',
      title: 'Milagres de Domingo',
      year: 2019,
      poster: milagres,
    },
  ],
  follow: null,
  today: '2026-11-20',
}

const LIST: ListView = {
  list: LISTS[0]!,
  name: 'Ana',
  covers: { tt9000601: milagres, tt9000301: null },
  viewer: 'owner',
}

const IARA = { handle: 'iara', name: 'Iara' }
const TEO = { handle: 'teo', name: 'Teo' }

/** Iara's Perfil as Ana sees it: not followed yet, one public Lista. */
const FRIEND: ProfileView = {
  profile: {
    ...IARA,
    memberSince: '2026-05-02',
    public: true,
    counts: {
      lists: 1,
      followers: 8,
      following: 4,
      watched: 17,
      history: 19,
      shows: 0,
    },
  },
  lists: [{ ...LISTS[0]!, owner: 'iara', title: 'Domingo com chuva' }],
  favorites: PROFILE.favorites,
  follow: { following: false },
  today: '2026-11-20',
}

/** What Iara saw in one week: more films than a row holds. */
const WEEK = (
  [
    ['tt9000101', 'O Farol de Areia', 2012, 8, farol],
    ['tt9000601', 'Milagres de Domingo', 2019, 7, milagres],
    ['tt9000301', 'Cais', 2008, null, null],
    ['tt9000401', 'A Última Sessão da Meia-Noite', 1998, 9, null],
    ['tt9000501', 'Sal', 2021, 6, farol],
    ['tt9000701', 'Quarto 12', 2015, 5, milagres],
    ['tt9000801', 'Noite sem Vento', 2003, 10, null],
  ] as const
).map(([film, title, year, rating, poster]) => ({
  ...watch(film, title, year, '2026-11-18', rating, { poster }),
  poster,
  with: film === 'tt9000601' ? { named: [TEO], you: true, others: 0 } : null,
}))

const BLOCK = {
  id: 'semana-2026-11-16',
  target: 'watches:iara.semana-2026-11-16',
  films: WEEK.length,
  from: '2026-11-16',
  to: '2026-11-19',
  source: null,
}

/** The route the last place of Iara's row opens. */
export const BLOCK_ROUTE = {
  kind: 'block',
  person: IARA,
  block: BLOCK,
} as const

const FEED: FeedView = {
  items: [
    {
      kind: 'block',
      at: '2026-11-19',
      person: IARA,
      ...BLOCK,
      watches: WEEK.slice(0, 5),
      poster: farol,
      counts: { hearts: 3, comments: 1, hearted: true },
    },
    {
      kind: 'block',
      at: '2026-11-18',
      person: TEO,
      ...BLOCK,
      id: 'import-letterboxd-2026-11-18',
      target: 'watches:teo.import-letterboxd-2026-11-18',
      films: 3,
      from: '2023-03-12',
      to: '2024-01-02',
      source: 'letterboxd',
      watches: WEEK.slice(0, 3),
      poster: farol,
      counts: { hearts: 0, comments: 0, hearted: false },
    },
    {
      kind: 'watch',
      at: '2026-11-19T22:10:00Z',
      person: IARA,
      watch: watch('tt9000101', 'O Farol de Areia', 2012, '2026-11-19', 8, {
        text: 'Fotografia linda, final um pouco corrido.',
      }),
      poster: farol,
      counts: { hearts: 2, comments: 1, hearted: false },
    },
    {
      kind: 'list',
      at: '2026-11-17T18:00:00Z',
      person: TEO,
      list: {
        id: 'c0ffee1234',
        title: 'Terror para iniciantes',
        description: 'Sem sustos baratos.',
        ranked: true,
        created: true,
        films: 6,
        preview: [
          { film: 'tt9000301', title: 'Cais', year: 2008, poster: null },
          {
            film: 'tt9000601',
            title: 'Milagres de Domingo',
            year: 2019,
            poster: milagres,
          },
        ],
      },
      poster: null,
    },
    {
      kind: 'session',
      at: '2026-11-15T23:30:00Z',
      person: IARA,
      watch: watch('tt9000601', 'Milagres de Domingo', 2019, '2026-11-15', 7),
      with: { named: [TEO], you: true, others: 1 },
      poster: milagres,
    },
  ],
  next: null,
}

const WRITEUPS: WriteupsView = {
  items: [
    {
      kind: 'watch',
      at: '2026-11-18T21:00:00Z',
      person: TEO,
      watch: watch('tt9000301', 'Cais', 2008, '2026-11-18', 9, {
        text: 'O silêncio do porto diz mais que qualquer diálogo.',
      }),
      poster: null,
      counts: { hearts: 5, comments: 0, hearted: false },
      popular: true,
    },
  ],
  next: null,
}

/** Whom she may add (#3200): what the text finds, or her Casa's and Sessões'. */
const people = (query = ''): ProfileSearchView => ({
  query,
  results: query ? [{ ...TEO, following: false }] : [],
  suggestions: query
    ? []
    : [
        { ...IARA, sessions: 4, household: true },
        { ...TEO, sessions: 1 },
      ],
  follows: 2,
})

const STATS: PersonalStats = {
  name: 'Ana',
  people: [
    { slug: 'ana', name: 'Ana' },
    { slug: 'iara', name: 'Iara' },
  ],
  selected: ['ana'],
  households: [{ household: 'casa-moreira', name: 'Casa Moreira' }],
  reviewYears: [2026, 2025],
  year: null,
  years: [2024, 2025, 2026],
  totals: {
    films: 128,
    viewings: 141,
    minutes: 128 * 108,
    withoutDuration: 2,
    directors: 97,
    countries: 21,
  },
  ratings: {
    count: 104,
    mean: 7.2,
    buckets: [1, 2, 3, 5, 9, 14, 22, 25, 15, 8],
    showRatings: 6,
  },
  calendar: {
    streak: { weeks: 9, start: '2026-08-03', end: '2026-10-05' },
    busyDays: 11,
    first: 112,
    repeats: 16,
    released: null,
    bars: [
      { key: '2024', viewings: 31 },
      { key: '2025', viewings: 52 },
      { key: '2026', viewings: 61 },
    ],
  },
  decades: [
    { decade: 1990, films: 14, mean: 7.4 },
    { decade: 2000, films: 33, mean: 7.0 },
    { decade: 2010, films: 52, mean: 7.3 },
    { decade: 2020, films: 29, mean: 7.1 },
  ],
  rankings: {
    genres: [
      { label: 'Drama', films: 61, mean: 7.5 },
      { label: 'Comédia', films: 28, mean: 6.9 },
      { label: 'Suspense', films: 19, mean: 7.1 },
    ],
    countries: [
      { label: 'Brasil', films: 34, mean: 7.6 },
      { label: 'França', films: 17, mean: 7.4 },
    ],
    directors: [{ label: 'Kleber Mendonça Filho', films: 4, mean: 8.5 }],
    cast: [{ label: 'Fernanda Montenegro', films: 5, mean: 8.2 }],
  },
  shows: {
    shows: 4,
    episodes: 57,
    minutes: 57 * 45,
    finished: 2,
    mostWatched: [{ title: 'Vila Serena', episodes: 22 }],
  },
}

const FILMS = {
  tt9000101: { title: 'O Farol de Areia', poster: farol },
  tt9000301: { title: 'Cais', poster: null },
  tt9000501: { title: 'Sal', poster: farol },
  tt9000601: { title: 'Milagres de Domingo', poster: milagres },
}
type FilmId = keyof typeof FILMS

const seen = (filmId: FilmId, rating: number) => ({
  filmId,
  ...FILMS[filmId],
  rating,
})

const REVIEW: PersonalReview = {
  year: 2026,
  name: 'Ana',
  totals: { films: 61, minutes: 61 * 106, viewings: 68, withoutDuration: 1 },
  shows: { shows: 3, episodes: 34, minutes: 34 * 44 },
  first: { title: 'Cais', rating: 6 },
  last: { title: 'O Farol de Areia', rating: 9 },
  top: [
    { title: 'O Farol de Areia', rating: 9, poster: farol },
    { title: 'Milagres de Domingo', rating: 8, poster: milagres },
    { title: 'Cais', rating: 6, poster: null },
  ],
  sessions: 14,
  favouriteChoice: {
    film: 'tt9000601',
    title: 'Milagres de Domingo',
    date: '2026-11-15',
    session: 'sessao-1',
  },
  values: { top: [], first: null, last: null, milestones: [] },
}

const SERIES = [
  { filmId: 'tt9000701', title: 'Vila Serena', poster: milagres },
  { filmId: 'tt9000801', title: 'A Casa Sem Porta', poster: farol },
].map((show, i) => ({ ...show, rating: 9 - i, kind: 'show' as const }))

const ANIME = [
  { filmId: 'tt9271301', title: 'Lanterna do Vale', poster: farol, rating: 9 },
  {
    filmId: 'tt9000901',
    title: 'O Menino e a Maré',
    poster: milagres,
    rating: 8,
    kind: 'show' as const,
  },
]

/** The year's story of a kind (#3323), as the server tells it. */
const storyOf = (kind: StatsKind, year: number): ReviewValues => {
  const films = [
    seen('tt9000101', 9),
    seen('tt9000601', 8),
    seen('tt9000501', 8),
    seen('tt9000301', 6),
  ]
  const own = {
    sessions: 14,
    favourite: {
      film: 'tt9000601',
      ...FILMS.tt9000601,
      date: `${year}-11-15`,
    },
  }
  if (isEmptyCut(kind, year))
    return { top: [], first: null, last: null, milestones: [], ...own }
  const first = {
    ...seen('tt9000301', 6),
    count: 1,
    date: `${year}-01-04`,
  }
  const episode = { ...SERIES[0]!, count: null, date: `${year}-11-19` }
  const marked = {
    ...seen('tt9000601', 8),
    count: 50,
    date: `${year}-09-12`,
  }
  if (kind === 'shows')
    return {
      top: SERIES,
      first: { ...SERIES[1]!, count: null, date: `${year}-01-09` },
      last: episode,
      milestones: [],
      ...own,
    }
  if (kind === 'anime')
    return {
      top: ANIME,
      first: { ...ANIME[0]!, count: 1, date: `${year}-02-01` },
      last: { ...ANIME[1]!, count: null, date: `${year}-10-23` },
      milestones: [],
      ...own,
    }
  const top = kind === 'all' ? [...films, ...SERIES] : films
  return {
    top: [...top].sort((a, b) => b.rating - a.rating).slice(0, 5),
    first,
    last:
      kind === 'all'
        ? episode
        : { ...seen('tt9000101', 9), count: 68, date: `${year}-11-18` },
    milestones: [marked],
    ...own,
  }
}

/** The one kind she saw nothing of: no anime in 2025. */
const isEmptyCut = (kind: StatsKind, year: number | null) =>
  kind === 'anime' && year === 2025

const CHOSEN = [
  {
    film: 'tt9000601',
    title: 'Milagres de Domingo',
    date: '2026-11-15',
    session: 'sessao-3',
  },
  {
    film: 'tt9000101',
    title: 'O Farol de Areia',
    date: '2026-06-02',
    session: 'sessao-2',
  },
  { film: 'tt9000301', title: 'Cais', date: '2026-02-21', session: 'sessao-1' },
]

const someone = (key: string, name: string, color: number): StatsPerson => ({
  key,
  name,
  color,
  initial: name.charAt(0),
})
const ANA_HERE = someone('ana', 'Ana', 3)
const IARA_HERE = someone('iara', 'Iara', 1)
const TEO_HERE = someone('teo', 'Teo', 2)

/** The Sessões some of them shared; no one says what each thought. */
const sharedBy = (people: readonly StatsPerson[]): GroupValues => {
  const [first, second] = people
  if (!first || !second) throw new Error('A group is of two or more')
  const chosen = (
    [
      ['sessao-5', '2026-11-15', 'tt9000601', first, 'leve', 'até 2h'],
      ['sessao-4', '2026-09-20', 'tt9000101', second, 'leve', 'até 2h'],
      ['sessao-3', '2026-06-02', 'tt9000101', first, 'pra pensar', null],
      ['sessao-2', '2026-02-21', 'tt9000301', first, 'leve', null],
      ['sessao-1', '2025-08-09', 'tt9000501', second, 'tenso', null],
    ] as const
  ).map(([session, date, film, by, mood, asked]) => ({
    session,
    date,
    film,
    ...FILMS[film],
    pickedBy: [by.key],
    moods: [mood],
    constraints: asked ? [asked] : [],
    reactions: [],
  }))
  return {
    people,
    sessions: 7,
    told: 5,
    versionsPerSession: 2.2,
    chosen,
    pickedBy: [
      { name: first.name, person: first, count: 3 },
      { name: second.name, person: second, count: 2 },
    ],
    swapped: [
      {
        film: 'tt9000301',
        ...FILMS.tt9000301,
        count: 3,
        by: [first.name, second.name],
      },
      { film: 'tt9000501', ...FILMS.tt9000501, count: 2, by: [second.name] },
    ],
    moods: [
      { name: 'leve', count: 3 },
      { name: 'pra pensar', count: 1 },
      { name: 'tenso', count: 1 },
    ],
    constraints: [{ name: 'até 2h', count: 2 }],
    satisfaction: [...chosen].reverse().map(({ session, date }, i) => ({
      session,
      date,
      people: Object.fromEntries(
        people.map(({ key }, n) => [key, 0.48 + ((i * 3 + n * 5) % 7) / 14]),
      ),
      disagreement: 0.16,
    })),
    bets: people.map(({ key }, n) => ({
      person: key,
      successes: 3 - n,
      failures: n,
    })),
    compatibility: [
      { people: [first.key, second.key], agreement: 0.72, shared: 21 },
    ],
  }
}

const IN_CASA = sharedBy([ANA_HERE, IARA_HERE, TEO_HERE])

const sideOf = (
  person: StatsPerson,
  films: number,
  mean: number,
  by: number,
): CompareSideValues => ({
  person,
  films,
  mean,
  buckets: [1, 2, 3, 5, 9, 14, 22, 25, 15, 8].map((n, i) =>
    Math.round(i > 6 ? n / by : n * by),
  ),
  genres: [
    { key: 'Q1', label: 'Drama', films: Math.round(films / 2 / by) },
    { key: 'Q2', label: 'Comédia', films: Math.round((films / 5) * by) },
    { key: 'Q3', label: 'Suspense', films: Math.round(films / 7) },
  ],
  directors: [
    { key: 'Q4', label: 'Kleber Mendonça Filho', films: Math.round(films / 9) },
    { key: 'Q5', label: 'Agnès Varda', films: Math.round((films / 12) * by) },
  ],
  decades: [1990, 2000, 2010, 2020].map((decade, i) => ({
    decade,
    films: Math.round((films * (i + 1)) / (by > 1 ? 14 - 2 * i : 10)),
  })),
})

const TOGETHER: NonNullable<PersonalStats['together']> = {
  group: sharedBy([{ ...ANA_HERE, name: 'Você' }, IARA_HERE]),
  compare: {
    sides: [
      sideOf({ ...ANA_HERE, name: 'Você' }, 128, 7.2, 1),
      sideOf(IARA_HERE, 74, 6.8, 1.4),
    ],
    pair: {
      agreement: 0.72,
      bothSeen: 31,
      shared: 21,
      minShared: 10,
      bothLoved: [
        { id: 'tt9000601', ...FILMS.tt9000601, ratings: [9, 10] },
        { id: 'tt9000101', ...FILMS.tt9000101, ratings: [9, 8] },
      ],
      disagreements: [{ id: 'tt9000301', ...FILMS.tt9000301, ratings: [9, 3] }],
    },
  },
}

const HOUSEHOLD: HouseholdStats = {
  household: 'casa-moreira',
  name: 'Casa Moreira',
  years: [2026, 2025],
  year: null,
  sessions: 23,
  withFeedback: 17,
  chosen: CHOSEN,
  values: IN_CASA,
}

const HOUSEHOLD_REVIEW: HouseholdReview = {
  year: 2026,
  name: 'Casa Moreira',
  sessions: 14,
  withFeedback: 9,
  chosen: CHOSEN,
  mostLiked: CHOSEN[0]!,
  mostDivided: CHOSEN[2]!,
  sharePath: '/casas/casa-moreira/retrospectiva/2026',
  years: [2026, 2025],
  values: {
    ...IN_CASA,
    versionsPerSession: undefined,
    moods: [],
    constraints: [],
    compatibility: [],
    satisfaction: IN_CASA.satisfaction.slice(-1),
    review: {
      liked: { session: 'sessao-5', mean: 8.7 },
      divided: { session: 'sessao-2' },
    },
  },
}

type Fields = Record<string, string | undefined>

/** A page of the titles behind a value, as many as it counts. */
function titlesOf(opening: StatsOpening, of: string, offset: number) {
  const { total, titles } = opening.titles[of] ?? opening.titles['total']!
  return {
    total,
    late: false,
    titles: Array.from({ length: Math.min(60, total - offset) }, (_, i) => ({
      ...titles[(offset + i) % titles.length]!,
      ...(offset + i >= titles.length && { id: `tt80${offset + i}` }),
    })),
  }
}

/** A list the opening has none of: a kind of the progress, the directors under another name, or by Nota. */
function entriesOf(
  opening: StatsOpening,
  { of, order }: Extract<StatsAsk, { part: 'entries' }>,
) {
  const { lists } = opening
  const kind = lists['progress']!.entries.filter(({ key }) =>
    key.startsWith(of + '/'),
  )
  const { entries } = lists[of] ?? lists['directors']!
  const all = kind.length > 0 ? kind : entries
  const shown =
    order === 'watched'
      ? all
      : all
          .filter(({ mean }) => mean !== null)
          .sort((a, b) => (b.mean ?? 0) - (a.mean ?? 0))
  return { total: shown.length, entries: shown, kinds: [], late: false }
}

/** Her whole Estatísticas (#3195), of the samples the site's stories draw: Iara has seen two films. */
function wholeStats(query: Fields) {
  const ask = statsAskOf(
    Object.fromEntries(
      Object.entries(query).filter(([, value]) => value !== undefined),
    ),
  )
  if (!ask) throw new Error('No client asks for this')
  const own = ask.person !== 'iara'
  const opening = !own
    ? FEW_TITLES
    : isEmptyCut(ask.kind, ask.year)
      ? NO_TITLES
      : MANY_TITLES(ask.kind, ask.year)
  if (ask.part === 'titles') return titlesOf(opening, ask.of, ask.offset)
  if (ask.part === 'entries') return entriesOf(opening, ask)
  return {
    person: own ? 'ana' : 'iara',
    name: own ? 'Ana' : 'Iara',
    own,
    people: STATS.people,
    households: own ? STATS.households : [],
    reviewYears: own ? STATS.reviewYears : [],
    opening,
  }
}

/** What her Favoritos are picked from (#3197): films, a series and an anime, most without a poster. */
const RATED: readonly FavoriteTitle[] = [
  ...PROFILE.favorites,
  ...(
    [
      ['tt9000701', 'Vila Serena', 2021, 'show', milagres],
      ['tt9000301', 'Cais', 2008, 'film', null],
      ['tt9000501', 'Sal', 2021, 'film', farol],
      ['tt9000801', 'O Menino e a Maré', 2016, 'show', null],
      ['tt9000401', 'A Última Sessão da Meia-Noite', 1998, 'film', null],
      ['tt9000901', 'Quarto 12', 2015, 'film', milagres],
      ['tt9001001', 'Noite sem Vento', 2003, 'film', null],
      ['tt9001101', 'Fronteira', 2010, 'film', farol],
    ] as const
  ).map(([film, title, year, kind, poster]) => ({
    film,
    title,
    ...(film === 'tt9000801' && { secondTitle: 'The Boy and the Tide' }),
    year,
    kind,
    poster,
  })),
]

/** What the search or her Notas give; with no Notas, `votes`. */
const choices = (
  source: FavoriteChoicesPage['source'],
  query?: string,
): FavoriteChoicesPage => ({
  source: query ? 'search' : source,
  titles: RATED.filter(
    ({ title }) => !query || title.toLowerCase().includes(query.toLowerCase()),
  ),
  next: null,
})

/** Someone with no Nota yet: the most voted titles. */
export const VOTED: FavoritesSource = {
  choices: async ({ query }) => choices('votes', query),
  save: async () => undefined,
}

/** What `/api/pessoal/*` answers each read, by its path. */
const READS: Readonly<Record<string, (query: Fields) => unknown>> = {
  perfil: (query) => ({
    ...(query.de === 'iara' ? FRIEND : PROFILE),
    ...(query.como === 'seguidor' && { asFollower: 'open' }),
  }),
  'favoritos-titulos': (query) => choices('ratings', query.q),
  historico: diaryPage,
  listas: () => ({ person: 'ana', lists: LISTS }),
  lista: () => LIST,
  feed: () => FEED,
  bloco: () => ({
    author: IARA,
    block: { ...BLOCK, watches: WEEK, next: null },
  }),
  resenhas: () => WRITEUPS,
  pessoas: (query) => people(query.q),
  convite: () => ({ profile: 'open', live: null }),
  estatisticas: (query) => {
    const year = query.ano ? Number(query.ano) : null
    if (query.como) return wholeStats(query)
    if (query.casa && query.retrospectiva) return { ...HOUSEHOLD_REVIEW, year }
    if (query.retrospectiva && year !== null) {
      const kind = statsKindOf(query.alvo) ?? 'films'
      return {
        ...REVIEW,
        year,
        kind,
        values: storyOf(kind, year),
        sharePath: `/u/ana/retrospectiva/${year}?tipo=${STATS_KIND_PARAM[kind]}`,
      }
    }
    if (query.casa) return { ...HOUSEHOLD, year }
    const selected = query.p?.split(',') ?? ['ana']
    return selected.length < 2
      ? { ...STATS, year }
      : {
          ...STATS,
          year,
          selected,
          others: [{ ...STATS, name: 'Iara' }],
          together: TOGETHER,
        }
  },
}

/** Her invite, once made (#3201). */
const INVITED: FriendInviteView = {
  profile: 'open',
  live: {
    url: `${ORIGIN}/u/ana#convite=${'a'.repeat(43)}.${'b'.repeat(43)}`,
    lastDay: '2026-11-26',
  },
}

/** Her Conta on the phone, signed in as Ana: what the native side would
 * hand over, from memory. */
async function conta(
  _action: 'conta',
  body: Record<string, unknown>,
): Promise<unknown> {
  switch (body.op) {
    case 'estado':
      return { signedIn: true, casa: true }
    case 'leitor':
      return { person: 'ana' }
    case 'edicoes':
      return { rows: [], id: 'edicoes-ana' }
    case 'ler': {
      const read = READS[String(body.path)]
      if (!read) throw new Error('No story read for ' + String(body.path))
      return read((body.query ?? {}) as Fields)
    }
    case 'agir':
      return body.path === 'convite-criar'
        ? { ok: true, invite: INVITED }
        : { ok: true }
    default:
      return { ok: true }
  }
}

export const ACCOUNT: PersonalClient = personalClient(conta, ORIGIN)

/** The same with her Perfil closed, which makes no invite until it opens. */
export const CLOSED_ACCOUNT: PersonalClient = {
  ...ACCOUNT,
  invite: async () => ({ profile: 'closed', live: null }),
  act: async (action, body) =>
    'open' in body && !body.open
      ? { ok: true, invite: { profile: 'closed', live: null } }
      : ACCOUNT.act(action, body),
}

/** A profile of the Casa without a Conta (#3680): her Listas, and no Perfil. */
export const WITHOUT_CONTA: PersonalClient = {
  ...ACCOUNT,
  profile: async (...of) => {
    const page = await ACCOUNT.profile(...of)
    return {
      ...page,
      noConta: true,
      profile: { ...page.profile, memberSince: '', public: false },
      favorites: [],
    }
  },
}

type FinderClient = ReturnType<typeof finderClient>

const TASTE_ITEMS: TasteItem[] = [
  {
    target: 'tt9000101',
    title: 'O Farol de Areia (2012)',
    favorite: true,
    rating: 9,
    editable: true,
  },
  {
    target: 'tt9000601',
    title: 'Milagres de Domingo (2019)',
    favorite: true,
    rating: 8,
  },
  {
    target: 'tt9000701',
    title: 'Vila Serena (2021)',
    favorite: false,
    rating: 7.5,
    derived: true,
  },
  {
    target: 'tt9000301',
    title: 'Cais (2008)',
    favorite: false,
    veto: 'nunca mais',
  },
  {
    target: 'terror',
    title: 'Terror',
    favorite: false,
    vetoOnly: true,
    veto: 'nada de terror',
  },
  {
    target: 'musical',
    title: 'Musical',
    favorite: false,
    vetoOnly: true,
  },
  {
    target: 'guerra',
    title: 'Guerra',
    favorite: false,
    vetoOnly: true,
  },
]

const TASTE: TasteView = {
  items: TASTE_ITEMS,
  posters: { tt9000101: farol, tt9000601: milagres, tt9000301: null },
  likes: {
    genres: ['Drama', 'Crime', 'Comédia', 'Romance'],
    directors: ['Fernando Meirelles', 'Walter Salles', 'Anna Muylaert'],
    actors: ['Fernanda Montenegro', 'Matheus Nachtergaele'],
    decades: ['Anos 2000', 'Anos 1990'],
  },
  said: [
    { text: '“adoro os filmes dele”', about: 'ama Walter Salles' },
    { text: '“comédia romântica me descansa”', about: 'gosta de Romance' },
  ],
  compatibility: [
    { name: 'Bruno', shared: 41, agreement: 0.88 },
    { name: 'Iara', shared: 27, agreement: 0.76 },
  ],
}

/** The TV client's reads of Ana's Perfil, Listas, Gosto, Estatísticas and
 * Amigos: the same data, as the Casa's device asks for it. */
export const TV_CLIENT: Pick<
  FinderClient,
  | 'removeEpisode'
  | 'diary'
  | 'editDiary'
  | 'createList'
  | 'saveList'
  | 'search'
  | 'sharedList'
  | 'tasteView'
  | 'favorites'
> & {
  socialProfile: (person: string, personal: boolean) => Promise<TvProfile>
  socialList: (
    person: string,
    id: string,
    personal: boolean,
  ) => Promise<ListView>
  friends: (person: string) => PersonalClient
} = {
  removeEpisode: async () => undefined,
  diary: async (_person, before, _mine, kinds) =>
    diaryPage({ antes: before, ...kinds }),
  editDiary: async () => ({ ok: true }),
  createList: async () => LISTS[0]!.id,
  saveList: async () => undefined,
  search: async () => [],
  sharedList: async () => LIST,
  tasteView: async (person) => (person === 'ana' ? TASTE : { items: [] }),
  socialProfile: async (_person, personal) => ({
    profile: await ACCOUNT.profile(null, !personal),
    history: await ACCOUNT.history(),
  }),
  socialList: async () => LIST,
  favorites: () => ACCOUNT.favorites,
  friends: () => ACCOUNT,
}

export const TV_WITHOUT_CONTA: typeof TV_CLIENT = {
  ...TV_CLIENT,
  socialProfile: async () => ({
    profile: await WITHOUT_CONTA.profile(),
    history: await ACCOUNT.history(),
  }),
}

/** The TV's Estatísticas reads, as `PersonalStatsArea` takes them. */
export const TV_STATS = {
  person: 'ana',
  pages: () => ACCOUNT.statsPages,
  read: (_person: string, year: number | null, people?: string[]) =>
    ACCOUNT.stats(year, people),
  review: (_person: string, target: Parameters<PersonalClient['review']>[0]) =>
    ACCOUNT.review(target),
  householdStats: (_person: string, household: string, year: number | null) =>
    ACCOUNT.householdStats(household, year),
}

/** The same for a profile without a Conta: only her own, with no Casa, no
 * one else and no address to share. */
export const TV_STATS_ALONE: typeof TV_STATS = {
  ...TV_STATS,
  pages: () => ({
    ...ACCOUNT.statsPages,
    page: async (asked) => ({
      ...(await ACCOUNT.statsPages.page(asked)),
      people: [ANA].map(({ person, name }) => ({ slug: person, name })),
      households: [],
    }),
  }),
  review: async (_person, target) =>
    ({
      ...(await ACCOUNT.review(target)),
      sharePath: undefined,
    }) as Awaited<ReturnType<PersonalClient['review']>>,
}

/** A QR the TV shows for a site page, read from memory. */
export async function siteQr(path: SitePath) {
  return { url: ORIGIN + path, qr: QR }
}
