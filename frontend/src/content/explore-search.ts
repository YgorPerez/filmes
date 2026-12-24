import type { ExploreHighlight } from '@filmes/finder/explore-chrome'
import { exploreSearch, type RatingModeSearch } from './gallery-search'
import { releasesSearch, type ReleasesSearch } from './paths'

// Explorar's address (#2715): the Galeria's query, Dar notas' with
// `avaliar=1`, or a Destaque that is a list of its own, `destaque=lancamentos`
// with the Lançamentos' filters (#1543) or `destaque=chegou`. Client-safe.

/** The Lançamentos under Explorar's header. */
export type ReleasesHighlight = ReleasesSearch & {
  readonly destaque: 'lancamentos'
}

/** Chegou under Explorar's header. */
export type ArrivalsHighlight = { readonly destaque: 'chegou' }

export type ExploreRouteSearch =
  | RatingModeSearch
  | ReleasesHighlight
  | ArrivalsHighlight

/** Explorar's query from the address: a Destaque of its own keeps only its
 * own filters; anything else is the Galeria's or Dar notas'. */
export function exploreRouteSearch(
  search: Record<string, unknown>,
): ExploreRouteSearch {
  if (search.destaque === 'lancamentos')
    return { destaque: 'lancamentos', ...releasesSearch(search) }
  if (search.destaque === 'chegou') return { destaque: 'chegou' }
  return exploreSearch(search)
}

/** The Destaque of its own the query shows, if any. */
export const highlightOf = (
  search: ExploreRouteSearch,
): ExploreHighlight | undefined =>
  'destaque' in search ? search.destaque : undefined

/** The Lançamentos' filters of the query, without the Destaque. */
export function releasesOf({
  destaque: _destaque,
  ...search
}: ReleasesHighlight): ReleasesSearch {
  return search
}
