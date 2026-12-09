// The Dica's page at each step (#1179), for its story and its test.

import type { TipPage } from '#/platform/tip'
import { OFFERS } from './watch-providers.fixture'

const OFFERED = {
  moods: ['leve', 'tenso', 'pra pensar', 'romântico'],
  households: [
    {
      slug: 'casa-do-bruno',
      name: 'Casa do Bruno',
      services: [{ id: 8, name: 'Netflix', logo: null }],
    },
  ],
  services: [
    { id: 8, name: 'Netflix', logo: null },
    { id: 119, name: 'Prime Video', logo: null },
    { id: 337, name: 'Disney+', logo: null },
  ],
} satisfies Partial<TipPage>

export const TIP_START: TipPage = { ...OFFERED, search: {}, draw: null }

export const TIP_MOOD: TipPage = {
  ...OFFERED,
  search: { tipo: 'filme' },
  draw: null,
}

export const TIP_WHERE: TipPage = {
  ...OFFERED,
  search: { tipo: 'filme', clima: 'leve' },
  draw: null,
}

const CHOSEN = {
  tipo: 'filme',
  clima: 'leve',
  onde: 'casa:casa-do-bruno',
} as const

export const TIP_FILM: TipPage = {
  ...OFFERED,
  search: CHOSEN,
  draw: {
    left: 4,
    after: [],
    film: {
      id: 'tt9000101',
      title: 'As Horas Lentas',
      year: 2021,
      kind: 'film',
      poster: null,
      reason: { kind: 'entity', name: 'Helena Prado' },
      lines: [
        'deu 10 de 10 a Fronteira (2008), também de Helena Prado',
        'está na sua lista do filmes',
      ],
      predicted: 8.3,
      providers: OFFERS,
    },
  },
}

export const TIP_NONE: TipPage = {
  ...OFFERED,
  search: CHOSEN,
  draw: { film: null, left: 0, after: [] },
}

export const TIP_DONE: TipPage = {
  ...OFFERED,
  search: { ...CHOSEN, fora: 'tt9000101' },
  draw: { film: null, left: 0, after: ['tt9000101'] },
}
