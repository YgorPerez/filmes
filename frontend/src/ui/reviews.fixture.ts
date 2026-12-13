// Resenhas for the stories (#1680): two popular ones, one behind a
// Spoiler, then two recent ones.

import type { ReviewCard } from '#/platform/public-reviews'

const review = (
  id: string,
  title: string,
  person: { handle: string; name: string },
  writeup: string,
  fields: Partial<ReviewCard> &
    Partial<Pick<ReviewCard['entry'], 'rating' | 'spoiler'>> = {},
): ReviewCard => {
  const { rating = null, spoiler = false, ...card } = fields
  return {
    kind: 'diary',
    at: '2026-12-12',
    person,
    poster: null,
    entry: {
      id,
      film: `tt${id.replace(/\D/g, '')}`,
      title,
      year: 2012,
      watched: '2026-12-11',
      rating,
      rewatched: false,
      writeup,
      spoiler,
    },
    counts: { hearts: 0, comments: 0 },
    popular: false,
    ...card,
  }
}

const BETO = { handle: 'beto', name: 'Beto' }
const CAIO = { handle: 'caio', name: 'Caio' }
const DORA = { handle: 'dora', name: 'Dora' }

export const REVIEW_ITEMS: readonly ReviewCard[] = [
  review(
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
  review('2026-12-09-1', 'Cais 2', CAIO, 'O barco afunda no final.', {
    rating: 6,
    spoiler: true,
    popular: true,
    counts: { hearts: 1, comments: 0 },
  }),
  review(
    '2026-12-12-1',
    'Quermesse',
    DORA,
    'Uma festa que dura o filme inteiro, e eu queria que durasse mais.',
    {
      rating: 8,
    },
  ),
  review(
    '2026-12-11-1',
    'Vila Serena',
    BETO,
    'Lento, mas o último plano paga tudo.',
  ),
]
