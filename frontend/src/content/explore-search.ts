import type { ExploreHighlight } from '@filmes/finder/explore-chrome'
import {
  exploreSearch,
  galleryHref,
  gallerySearch,
  ratingModeHref,
  ratingModeSearch,
  type RatingModeSearch,
} from './gallery-search'
import {
  ARRIVALS_HREF,
  releasesHref,
  releasesSearch,
  type ReleasesSearch,
} from './paths'

// Explorar's address (#2715): the Galeria's query, or a Destaque that is a
// list of its own, `destaque=lancamentos` with the Lançamentos' filters
// (#1543) or `destaque=chegou`. `avaliar=1` beside any of them says Dar notas
// is on over that list (#3174), and `feito`, `vistos` and `erro` what Pronto
// did: none of these changes what the list reads (`exploreList`). With
// `pessoa`, it is the page where she rates for another Pessoa. Client-safe.

/** What the address says beside the list. */
type RateState = Pick<RatingModeSearch, 'avaliar' | 'feito' | 'vistos' | 'erro'>

/** The Lançamentos under Explorar's header. */
export type ReleasesHighlight = ReleasesSearch &
  RateState & { readonly destaque: 'lancamentos' }

/** Chegou under Explorar's header. */
export type ArrivalsHighlight = RateState & { readonly destaque: 'chegou' }

export type ExploreRouteSearch =
  | RatingModeSearch
  | ReleasesHighlight
  | ArrivalsHighlight

/** The `RateState` of the address, without what it does not say. */
function rateState(search: Record<string, unknown>): RateState {
  const { feito, vistos, erro } = ratingModeSearch(search)
  return {
    ...(String(search.avaliar) === '1' && { avaliar: 1 as const }),
    ...(feito !== undefined && { feito }),
    ...(vistos !== undefined && { vistos }),
    ...(erro !== undefined && { erro }),
  }
}

/** Explorar's query from the address: a Destaque of its own keeps only its
 * own filters; anything else is the Galeria's. */
export function exploreRouteSearch(
  search: Record<string, unknown>,
): ExploreRouteSearch {
  if (search.destaque === 'lancamentos')
    return {
      ...rateState(search),
      destaque: 'lancamentos',
      ...releasesSearch(search),
    }
  if (search.destaque === 'chegou')
    return { ...rateState(search), destaque: 'chegou' }
  return { ...rateState(search), ...exploreSearch(search) }
}

/** The Destaque of its own the query shows, if any. */
export const highlightOf = (
  search: ExploreRouteSearch,
): ExploreHighlight | undefined =>
  'destaque' in search ? search.destaque : undefined

/** The Lançamentos' filters of the query, without the Destaque. */
export const releasesOf = (search: ReleasesHighlight): ReleasesSearch =>
  releasesSearch(search)

/** The list the query shows, whether Dar notas is on or not. */
export function exploreList(search: ExploreRouteSearch): ExploreRouteSearch {
  if (!('destaque' in search))
    return search.pessoa ? search : gallerySearch(search)
  return search.destaque === 'chegou'
    ? { destaque: 'chegou' }
    : { destaque: 'lancamentos', ...releasesOf(search) }
}

/** The address of that list. */
export function listHref(search: ExploreRouteSearch): string {
  if (!('destaque' in search)) return galleryHref(gallerySearch(search))
  return search.destaque === 'chegou'
    ? ARRIVALS_HREF
    : releasesHref(releasesOf(search))
}

/** The address `href` of a list with Dar notas on. */
export function rateHref(href: string): string {
  const [path, query] = href.split('?')
  return `${path}?avaliar=1${query ? `&${query}` : ''}`
}

/** The whole address of the query. */
export function exploreHref(search: ExploreRouteSearch): string {
  if ('pessoa' in search && search.pessoa) return ratingModeHref(search)
  const list = listHref(search)
  const said = new URLSearchParams()
  for (const key of ['feito', 'vistos', 'erro'] as const)
    if (search[key] !== undefined) said.set(key, String(search[key]))
  const href = search.avaliar ? rateHref(list) : list
  return said.size
    ? `${href}${href.includes('?') ? '&' : '?'}${said.toString()}`
    : href
}

/** Another list's query, with Dar notas as it is. */
export const keepRate =
  <const S extends object>(next: S) =>
  ({ avaliar }: ExploreRouteSearch) =>
    avaliar ? { avaliar, ...next } : next
