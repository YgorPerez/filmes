import type { Link } from '@filmes/engine'

/** What a name did in a film. Apart from the title search (`film-search.ts`),
 * which Explorar loads only as she searches. */
export const LINK_WORDS = {
  director: 'direção',
  writer: 'roteiro',
  cast: 'elenco',
  series: 'série',
  genre: 'gênero',
  cinematography: 'fotografia',
  producer: 'produção',
  creator: 'criação',
} satisfies Record<Link, string>
