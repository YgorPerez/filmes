// The Catálogo search of the screens that take IDs (#128): the Pessoa's
// page, "Parecido com" in Nova Sessão and "Outro filme" in Feedback. A
// plain GET (`?buscar=`), so it works before the JavaScript. Server only.
// The app's search (`appCatalogSearch`) is in `people.ts`, whose module
// already has the engine: `engine.ts` is at fallow's coupling limit.

import {
  searchCatalog,
  searchTags,
  type CatalogSearch,
  type Engine,
  type Outcome,
  type TagMatch,
} from '@filmes/engine'
import type { CatalogScope } from '#/content/catalog-search'

/** Why there is no result list: the query is too short for the engine, or
 * the engine cannot run here. */
export type SearchRefusal = 'curta' | 'indisponivel'

export type SearchAnswer =
  | { readonly query: string; readonly found: CatalogSearch }
  | { readonly query: string; readonly refused: SearchRefusal }

/** A search's answer from the engine's outcome. */
function answerOf<A>(
  query: string,
  outcome: Outcome<A>,
): { query: string; found: A } | { query: string; refused: SearchRefusal } {
  if (outcome.exitCode === 0) return { query, found: outcome.output }
  const { code, message } = outcome.output.error
  if (code === 'invalid_usage') return { query, refused: 'curta' }
  console.error(`engine: ${code}: ${message}`)
  return { query, refused: 'indisponivel' }
}

/** The kinds each scope searches; every kind when absent. */
const KINDS = { films: ['film'], people: ['person'], all: undefined } as const

/** Searches as the screen's scope asks: films only, people only (Com,
 * #650), or every kind. */
export const catalogSearch = async (
  run: Engine['run'],
  query: string,
  scope: CatalogScope,
): Promise<SearchAnswer> =>
  answerOf(
    query,
    await run(
      searchCatalog({ query, ...(KINDS[scope] && { kinds: KINDS[scope] }) }),
    ),
  )

/** The tag picker's search (#588): the tags and subgenres a request may
 * name. */
export type TagAnswer =
  | { readonly query: string; readonly found: ReadonlyArray<TagMatch> }
  | { readonly query: string; readonly refused: SearchRefusal }

/** Searches the tag vocabulary (`searchTags`), as many as the picker
 * lists. */
export const tagSearch = async (
  run: Engine['run'],
  query: string,
): Promise<TagAnswer> => {
  const answer = answerOf(query, await run(searchTags({ query, limit: 8 })))
  return 'found' in answer ? { query, found: answer.found.tags } : answer
}
