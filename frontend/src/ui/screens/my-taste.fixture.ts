// Bruno's Meu gosto for the screen stories (#2723): his page, his
// Moderação and what each part of Meu gosto loads besides, as the loader
// gives them (`my-taste-queries.ts`), with films of the e2e's fixture.
import farol from '../fixture-posters/tt9000101.svg?url'
import milagres from '../fixture-posters/tt9000601.svg?url'
import type { PersonPage } from '#/platform/people'
import type { MyTasteData } from '../my-taste-queries'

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
  openQuestions: [],
  favorites: [
    {
      film: 'tt9000101',
      title: 'O Farol de Areia',
      year: 2012,
      poster: farol,
    },
    {
      film: 'tt9000601',
      title: 'Milagres de Domingo',
      year: 2019,
      poster: milagres,
    },
    { film: 'tt0317248', title: 'Cidade de Deus', year: 2002, poster: null },
    { film: 'tt0140888', title: 'Central do Brasil', year: 1998, poster: null },
  ],
  ratings: [
    {
      filmId: 'tt0317248',
      title: 'Cidade de Deus',
      originalTitle: null,
      rating: 5,
      date: '2026-09-01',
      source: 'letterboxd',
      kind: 'rating',
      factId: 'nota-1',
    },
    {
      filmId: 'tt0140888',
      title: 'Central do Brasil',
      originalTitle: null,
      rating: 4,
      date: '2026-09-03',
      source: 'site',
      kind: 'rating',
      factId: 'nota-2',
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
  trakt: null,
  pending: 0,
  taste: null,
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

/** Gosto: his glance, Favoritos, Notas, taste and Programas. */
export const TASTE: MyTasteData = {
  ...BASE,
  ...NONE,
  trakt: 'disconnected',
  pending: 2,
  taste: null,
  programs: null,
}

/** Dados e apps. */
export const DATA: MyTasteData = {
  ...BASE,
  ...NONE,
  start: { mcpUrl: 'https://finder.temestudo.cloud/mcp', setup: null },
}

/** Conta. */
export const ACCOUNT: MyTasteData = {
  ...BASE,
  ...NONE,
  profile: { handle: 'bruno', public: true, showHistory: true },
  push: null,
  connections: [],
  reports: { automatic: true, notice: null },
}
