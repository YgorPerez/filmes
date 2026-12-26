import type { Facet } from './facet-page.ts'
import { facetOf } from './facet-page.ts'
import { KIND_PARAM } from './filter-fields.ts'
import { gallerySearch, type GallerySearch } from './filter-query.ts'

// The Parecidos of a title past the first 24 of its tab (#3841): the 100 most like it, read as Explorar's titles are
// (`readGallery`, `explorar`) and narrowed by its filters. They have one kind, the title's, and one order, the
// Parecido's, so neither is a filter here.

export type SimilarList = { readonly kind: 'similar'; readonly id: string }

/** What Explorar's reads may be narrowed to: a page's titles (#3817) or the
 * ones most like another. */
export type Within = Facet | SimilarList

export function withinOf(value: unknown): Within | undefined {
  const { kind, id } = (value ?? {}) as { kind?: unknown; id?: unknown }
  return kind === 'similar'
    ? typeof id === 'string' && /^tt\d{7,10}$/.test(id)
      ? { kind, id }
      : undefined
    : facetOf(value)
}

/** The filters of the list in a query; what else it has is not theirs. */
export function similarSearch(search: Record<string, unknown>): GallerySearch {
  const {
    q: _title,
    lista_id: _list,
    ordem: _order,
    tipo: _kind,
    'sem-tipo': _notKind,
    ...filters
  } = gallerySearch(search)
  return filters
}

/** Filtros without what every title of the list has alike. */
export const similarGroups = <G extends { readonly key: string }>(
  groups: readonly G[],
) => groups.filter(({ key }) => key !== 'ordem' && key !== KIND_PARAM.include)

export const SIMILAR_LIST = {
  label: 'Parecidos',
  empty: 'Nenhum parecido com esses filtros',
  emptyHint: 'Os filtros valem para os 100 títulos mais parecidos.',
  clear: 'Limpar filtros',
} as const

/** The filters she put over the Parecidos of the title `screen` shows, in the
 * app: a title opened from it has none. */
export function similarOn<S extends { readonly film: string }>(screen: {
  readonly film?: unknown
  readonly similar?: S
}): S | undefined {
  const film = screen.film as { readonly id?: string } | undefined
  return film && screen.similar?.film === film.id ? screen.similar : undefined
}
