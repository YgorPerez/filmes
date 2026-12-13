// Feed items for the Feed's stories and tests (#599): an entry with a Nota
// and a Resenha, one with a Spoiler, a rewatch with no words and a Lista.

import type { FeedCard, WatchedCard, WatchedRow } from '#/platform/feed'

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

/** A Sessão's film on Beto's timeline (#1681): the night and his Nota,
 * with a comment on his mark. */
export const FEED_PICK: FeedCard = {
  kind: 'session',
  at: '2026-11-15',
  person: BETO,
  poster: null,
  counts: { hearts: 0, comments: 1 },
  pick: {
    id: '0123456789abcdef',
    film: 'tt9000104',
    title: 'Sal e Ferrugem',
    year: 2019,
    kind: 'film',
    day: '2026-11-15',
    rating: 8,
  },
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

/** "Também viram" (#1681): Beto with more films than his row shows, and
 * Caio with two, one of them hearted. */
export const WATCHED_ROWS: readonly WatchedRow[] = [
  {
    person: BETO,
    total: 812,
    films: [
      mark('tt9000201', 'Cais 2', 6),
      mark('tt9000301', 'Quermesse', null, { year: 2015 }),
      mark('tt9000101', 'O Farol de Areia', 9),
      mark('tt9000102', 'As Horas Lentas', 7),
      mark('tt9000103', 'Jardim Suspenso', 10),
      mark('tt9000105', 'Deserto Branco', 5),
      mark('tt9000106', 'Pequenos Milagres', 8),
      mark('tt9000107', 'Vila Serena', null),
    ],
  },
  {
    person: CAIO,
    total: 2,
    films: [
      mark('tt9000101', 'O Farol de Areia', 8, {
        counts: { hearts: 2, comments: 1 },
      }),
      mark('tt9000102', 'As Horas Lentas', null),
    ],
  },
]
