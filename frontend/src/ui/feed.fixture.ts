// Feed items for the Feed's stories and tests (#599): an entry with a Nota
// and a Resenha, one with a Spoiler, a rewatch with no words and a Lista.

import type { FeedCard } from '#/platform/feed'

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
