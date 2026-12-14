// Resenhas for the stories (#1680): two popular ones, one behind a
// Spoiler, then two recent ones.

import type { WriteupCard } from '#/platform/public-writeups'

const writeup = (
  id: string,
  title: string,
  person: { handle: string; name: string },
  text: string,
  fields: Partial<WriteupCard> &
    Partial<Pick<WriteupCard['watch'], 'rating' | 'spoiler'>> = {},
): WriteupCard => {
  const { rating = null, spoiler = false, ...card } = fields
  const film = `tt${id.replace(/\D/g, '')}`
  return {
    kind: 'watch',
    at: '2026-12-12',
    person,
    poster: null,
    watch: {
      id,
      film,
      title,
      originalTitle: null,
      year: 2012,
      kind: 'film',
      day: '2026-12-11',
      recorded: '2026-12-12',
      source: { kind: 'app', name: 'filmes', session: null },
      rating,
      text,
      spoiler,
      rewatch: false,
      // A watch that was a Diário entry keeps its target (#1744).
      target: `diary:${id}`,
    },
    counts: { hearts: 0, comments: 0 },
    popular: false,
    ...card,
  }
}

const BETO = { handle: 'beto', name: 'Beto' }
const CAIO = { handle: 'caio', name: 'Caio' }
const DORA = { handle: 'dora', name: 'Dora' }

export const REVIEW_ITEMS: readonly WriteupCard[] = [
  writeup(
    '2026-12-10-1',
    'O Farol de Areia',
    BETO,
    'A areia sobe e o farol fica. Saí sem falar por meia hora.',
    {
      rating: 9,
      popular: true,
      counts: { hearts: 5, comments: 2 },
    },
  ),
  writeup('2026-12-09-1', 'Cais 2', CAIO, 'O barco afunda no final.', {
    rating: 6,
    spoiler: true,
    popular: true,
    counts: { hearts: 1, comments: 0 },
  }),
  writeup(
    '2026-12-12-1',
    'Quermesse',
    DORA,
    'Uma festa que dura o filme inteiro, e eu queria que durasse mais.',
    {
      rating: 8,
    },
  ),
  writeup(
    '2026-12-11-1',
    'Vila Serena',
    BETO,
    'Lento, mas o último plano paga tudo.',
  ),
]
