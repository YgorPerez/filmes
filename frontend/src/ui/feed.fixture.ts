// Feed items for the Feed's stories and tests (#599): an entry with a Nota
// and a Resenha, one with a Spoiler, a rewatch with no words and a Lista;
// a Sessão's film, an app watch and an import day (#1746); and a Perfil's
// "Já viu".

import type { FeedCard, WatchedCard } from '#/platform/feed'

const BETO = { handle: 'beto', name: 'Beto' }
const CAIO = { handle: 'caio', name: 'Caio' }

const entry = (
  id: string,
  title: string,
  fields: Partial<Extract<FeedCard, { kind: 'diary' }>['entry']> = {},
  person = BETO,
): FeedCard => ({
  kind: 'diary',
  at: '2026-11-20',
  person,
  poster: null,
  entry: {
    id,
    film: `tt${id.replace(/\D/g, '')}`,
    title,
    year: 2012,
    watched: '2026-11-19',
    rating: null,
    rewatched: false,
    writeup: null,
    spoiler: false,
    ...fields,
  },
})

export const FEED_ITEMS: readonly FeedCard[] = [
  {
    ...entry('2026-11-20-2', 'O Farol de Areia', {
      rating: 9,
      writeup:
        'O farol no fim, e a areia que não para de subir. Vi no cinema da praça, com a sala quase vazia, e saí sem conseguir falar por meia hora. A trilha some nos momentos certos e volta quando a gente menos espera; o último plano dura o tempo exato. Quero ver de novo com alguém que não conhece a história, só para olhar a cara da pessoa no final.',
    }),
    counts: { hearts: 2, comments: 1 },
  },
  entry('2026-11-20-1', 'Cais 2', {
    rating: 6,
    writeup: 'O barco afunda no final.',
    spoiler: true,
  }),
  {
    kind: 'list',
    at: '2026-11-19',
    person: CAIO,
    poster: null,
    list: {
      id: 'a1b2c3d4e5',
      title: 'Para ver com chuva',
      description: 'Filmes de tarde cinza.',
      ranked: true,
      created: true,
      films: 7,
      preview: [
        { film: 'tt9000101', title: 'O Farol de Areia', year: 2012 },
        { film: 'tt9000103', title: 'Quermesse', year: 2015 },
      ],
    },
  },
  entry('2026-11-18-1', 'Quermesse', { rewatched: true, watched: null }, CAIO),
]

const watch = (
  film: string,
  title: string,
  fields: Partial<Extract<FeedCard, { kind: 'watch' }>['watch']> = {},
): Extract<FeedCard, { kind: 'watch' }>['watch'] => ({
  id: `ja_visto:${film}`,
  film,
  title,
  originalTitle: null,
  year: 2014,
  kind: 'film',
  day: '2026-11-15',
  recorded: '2026-11-16',
  source: { kind: 'app', name: 'página do filme', session: null },
  rating: null,
  text: null,
  spoiler: false,
  rewatch: false,
  target: `seen:beto.${film}`,
  ...fields,
})

/** A Sessão's film on Beto's timeline (#1681, #1746): the night, his Nota
 * and who watched with him, with a comment on his mark. */
export const FEED_PICK: FeedCard = {
  kind: 'session',
  at: '2026-11-15',
  person: BETO,
  poster: null,
  counts: { hearts: 0, comments: 1 },
  watch: watch('tt9000104', 'Sal e Ferrugem', {
    year: 2019,
    rating: 8,
    source: {
      kind: 'session',
      name: 'Feedback da Sessão 2026-11-15',
      session: null,
    },
  }),
  with: { named: [CAIO], you: true, others: 2 },
}

/** A Já vi Caio gave in the app, without a day. */
export const FEED_WATCH: FeedCard = {
  kind: 'watch',
  at: '2026-11-12',
  person: CAIO,
  poster: null,
  watch: watch('tt9000201', 'Cais 2', {
    day: null,
    recorded: '2026-11-12',
    rating: 7,
    target: 'seen:caio.tt9000201',
  }),
}

/** Beto's Letterboxd on 12 mar 2023: three films, one card. */
export const FEED_IMPORTS: FeedCard = {
  kind: 'imports',
  at: '2023-03-12',
  person: BETO,
  poster: null,
  day: '2023-03-12',
  source: { kind: 'letterboxd', name: 'Letterboxd de Beto', session: null },
  watches: [
    ['tt9000101', 'O Farol de Areia', 9],
    ['tt9000102', 'As Horas Lentas', null],
    ['tt9000303', 'Rio Abaixo', 6],
  ].map(([film, title, rating]) =>
    watch(String(film), String(title), {
      day: '2023-03-12',
      rating: typeof rating === 'number' ? rating : null,
      source: { kind: 'letterboxd', name: 'Letterboxd de Beto', session: null },
    }),
  ),
}

const mark = (
  film: string,
  title: string,
  rating: number | null,
  extra: Partial<WatchedCard> = {},
): WatchedCard => ({
  film,
  title,
  year: 2014,
  kind: 'film',
  rating,
  recorded: '2026-11-12',
  nights: [],
  poster: null,
  ...extra,
})

/** Beto's "Já viu" (#1681): his films, one of them hearted. */
export const WATCHED_FILMS: readonly WatchedCard[] = [
  mark('tt9000201', 'Cais 2', 6),
  mark('tt9000301', 'Quermesse', null, { year: 2015 }),
  mark('tt9000101', 'O Farol de Areia', 10, {
    counts: { hearts: 2, comments: 1 },
  }),
  mark('tt9000102', 'As Horas Lentas', 7),
  mark('tt9000103', 'Jardim Suspenso', 10),
]
