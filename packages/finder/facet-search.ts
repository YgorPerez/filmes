import { gallerySearch, type GallerySearch } from './filter-query.ts'

// The query of the page of a studio, a country or a language (#3817). The site's routes validate their search with it,
// in the entry chunk that every page loads, so it stays this small: the rest is in `facet-page.ts`.

export type FacetSearch = Omit<GallerySearch, 'q' | 'lista_id' | 'ordem'> & {
  readonly ordem?: 'votos'
}

/** The page's query from the address. */
export function facetSearch(search: Record<string, unknown>): FacetSearch {
  const {
    q: _title,
    lista_id: _list,
    ordem: _order,
    ...filters
  } = gallerySearch(search)
  return { ...filters, ...(search.ordem === 'votos' && { ordem: 'votos' }) }
}
