// Bruno's Meu gosto for the screen stories (#2723): his page, his
// Moderação and what each part of Meu gosto loads besides, as the loader
// gives them (`my-taste-queries.ts`), with films of the e2e's fixture.
import { POSTERS } from './social-samples.fixture'
import farol from '../fixture-posters/tt9000101.svg?url'
import milagres from '../fixture-posters/tt9000601.svg?url'
import type { PersonPage } from '#/platform/people'
import type { MyTasteData } from '../my-taste-queries'
import { DEFAULT_CHOICES } from './household-samples.fixture'

const PAGE: PersonPage = {
  person: 'bruno',
  name: 'Bruno',
  aliases: [],
  owner: true,
  vetoes: [
    {
      text: 'Nada de terror',
      target: 'genero:Terror',
      label: 'Terror',
      date: '2026-10-02',
      factId: 'veto-1',
    },
  ],
  stated: [
    {
      text: 'Amo Cidade de Deus',
      source: 'site',
      date: '2026-10-10',
      specific: true,
      reaction: null,
      target: 'tt0317248',
      label: 'Cidade de Deus',
      kind: 'stated',
      strength: 'strong',
      rating: 5,
      factId: 'stated-1',
    },
  ],
  reports: [],
  seen: [],
  watched: { films: 48, viewings: 69, shows: 3 },
  openQuestions: [],
  favorites: [
    {
      film: 'tt9000101',
      kind: 'film',
      title: 'O Farol de Areia',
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
    {
      film: 'tt0317248',
      kind: 'film',
      title: 'Cidade de Deus',
      year: 2002,
      poster: null,
    },
    {
      film: 'tt0140888',
      kind: 'film',
      title: 'Central do Brasil',
      year: 1998,
      poster: null,
    },
  ],
  ratings: [
    {
      filmId: 'tt9000101',
      title: 'O Farol de Areia',
      originalTitle: null,
      rating: 4.5,
      date: '2026-11-18',
      source: 'notas no site',
      kind: 'rating',
      factId: 'nota-4',
    },
    {
      filmId: 'tt9000601',
      title: 'Milagres de Domingo',
      originalTitle: null,
      rating: 3.5,
      date: '2026-11-02',
      source: 'notas no site',
      kind: 'rating',
      factId: 'nota-3',
    },
    {
      filmId: 'tt0140888',
      title: 'Central do Brasil',
      originalTitle: null,
      rating: 4,
      date: '2026-09-03',
      source: 'notas no site',
      kind: 'rating',
      factId: 'nota-2',
    },
    {
      filmId: 'tt0317248',
      title: 'Cidade de Deus',
      originalTitle: null,
      rating: 5,
      date: '2026-09-01',
      source: 'Letterboxd do Bruno',
      kind: 'rating',
      factId: 'nota-1',
    },
  ],
  tagGroups: [{ key: 'genero', label: 'Gênero' }],
  viewer: { person: 'bruno', name: 'Bruno', admin: false },
  sessions: { total: 4, recent: [], satisfaction: { value: 0.8, sessions: 3 } },
  imported: true,
  likes: {
    person: 'bruno',
    liked: 24,
    genres: ['Drama', 'Crime', 'Comédia'],
    directors: ['Fernando Meirelles', 'Walter Salles'],
  },
  compatibility: null,
  keepers: [],
  progress: { rated: 32, needed: 20 },
}

const NONE = {
  start: undefined,
  pending: 0,
  profile: null,
  programs: null,
  restore: null,
  push: undefined,
  connections: null,
  reports: undefined,
} as const

const BASE = {
  page: PAGE,
  moderation: { blocked: [], hidden: null },
}

/** Meu gosto, with two films of an import to confirm. */
export const TASTE: MyTasteData = {
  ...BASE,
  ...NONE,
  pending: 2,
}

/** Dados e apps. */
export const DATA: MyTasteData = {
  ...BASE,
  ...NONE,
  start: { mcpUrl: 'https://finder.temestudo.cloud/mcp', setup: null },
}

/** Conta. */
export const ACCOUNT = {
  ...BASE,
  ...NONE,
  profile: { handle: 'bruno', public: true, showHistory: true },
  push: null,
  connections: [],
  reports: { automatic: true, notice: null },
} satisfies MyTasteData

// Someone with a life in the app (#2985): 67 Notas, four Vetos, seven things
// she said, two others told of her and five people to compare with.

const TITLES = [
  'Cidade de Deus',
  'Central do Brasil',
  'O Farol de Areia',
  'Milagres de Domingo',
  'Vila Serena',
  'Noite de Estreia',
  'Ponte Aérea',
  'Casa Cheia',
] as const

const film = (n: number) => ({
  filmId: `tt91${String(n).padStart(5, '0')}`,
  title: TITLES[n % TITLES.length] ?? '',
  year: 1996 + (n % 24),
})

/** Their posters; some have none. */
export const ratingPosters = async (ids: readonly string[]) =>
  Object.fromEntries(
    ids.map((id) => [
      id,
      POSTERS[
        ['tt9000101', 'tt9000601'][(Number(id.slice(2)) % 8) - 2] ?? ''
      ] ?? null,
    ]),
  )

const RATINGS: NonNullable<PersonPage['ratings']> = Array.from(
  { length: 67 },
  (_, n) => ({
    ...film(n),
    originalTitle: null,
    rating: 5 - (n % 7) / 2,
    // The newest first, as the engine gives them.
    date: new Date(Date.UTC(2026, 10, 18 - n * 5)).toISOString().slice(0, 10),
    source: n % 3 === 0 ? 'notas no site' : 'Letterboxd do Bruno',
    kind: 'rating',
    factId: `nota-${n}`,
  }),
)

const liked = (labels: readonly string[], key = (label: string) => label) =>
  labels.map((label, n) => ({
    key: key(label),
    label,
    mean: 4.6 - n / 10,
    count: 14 - n * 2,
    films: [0, 1, 2].map((i) => ({ ...film(n + i), rating: 5 - i / 2 })),
  }))

const statement = (
  n: number,
  text: string,
  kind: 'stated' | 'report',
  label: string,
): PersonPage['stated'][number] => ({
  text,
  source: kind === 'stated' ? 'conversa com o Dono' : 'descrição de Iara',
  date: `2026-10-0${n}`,
  specific: true,
  reaction: 'like',
  target: `Q90000${n}`,
  label,
  kind,
  strength: n % 2 === 0 ? 'strong' : 'moderate',
  rating: null,
  factId: `${kind === 'stated' ? 'declarados' : 'relatos'}:${n}`,
})

const FULL_PAGE: PersonPage = {
  ...PAGE,
  ratings: RATINGS,
  progress: { rated: 67, needed: 20 },
  vetoes: ['Terror', 'Musical', 'Guerra', 'Lento demais'].map((label, n) => ({
    text: `nada de ${label.toLowerCase()}`,
    target: `genero:${label}`,
    label,
    date: `2026-10-0${n + 1}`,
    factId: `vetos:${n}`,
  })),
  stated: [
    'adoro os filmes dele',
    'gosto de história de família',
    'comédia romântica me descansa depois de um dia cheio',
    'gosto de filme passado no Recife',
    'documentário de música eu sempre vejo',
    'prefiro filme de até duas horas',
    'gosto quando o final fica aberto',
  ].map((text, n) => statement(n + 1, text, 'stated', 'Walter Salles')),
  reports: ['dormiu num filme de super-herói', 'riu muito com comédia'].map(
    (text, n) => statement(n + 1, text, 'report', 'Comédia'),
  ),
  tasteAnalysis: {
    ratings: 67,
    median: 3.5,
    genres: liked(['Drama', 'Crime', 'Comédia', 'Romance', 'Documentário']),
    directors: liked(['Fernando Meirelles', 'Walter Salles', 'Anna Muylaert']),
    actors: liked(['Fernanda Montenegro', 'Matheus Nachtergaele']),
    decades: liked(['2000', '1990']),
  },
  compatibility: {
    person: 'bruno',
    minShared: 5,
    others: ['Iara', 'Quim', 'Vera', 'Lara', 'Olga'].map((name, n) => ({
      person: name.toLowerCase(),
      name,
      shared: 41 - n * 7,
      agreement: 0.88 - n * 0.06,
      agree: [{ ...film(n), mine: 9, theirs: 9 }],
      diverge: [{ ...film(n + 3), mine: 9, theirs: 4 }],
    })),
  },
}

const PROGRAMS = [
  'Noite com as crianças',
  'Encontro',
  'Sexta leve',
  'Domingo em família',
  'Clássico',
]

/** Gosto, of someone with 67 Notas. */
export const FULL_TASTE: MyTasteData = {
  ...TASTE,
  page: FULL_PAGE,
  pending: 0,
}

/** The Programas Meu gosto leads to. */
export const TASTE_PROGRAMS: MyTasteData = {
  ...BASE,
  ...NONE,
  programs: {
    programs: PROGRAMS.map((name) => ({
      name,
      own: false,
      fields: { moods: ['leve'], maxDuration: 110 },
    })),
    changed: false,
    choices: DEFAULT_CHOICES!,
  },
}
