import type { ReactNode } from 'react'

import type { tvTitleSearch } from './tv-title-search'
import type { Discovery, Filters, Option } from './discovery'
import {
  type CatalogMemory,
  catalogKind,
  restoreCatalog,
} from './catalog-memory.ts'
import type { Film } from './screens'

export type Search = {
  rating?: { person: string; film?: Film }
  memory?: CatalogMemory
  live?: ReturnType<typeof tvTitleSearch>
  filters?: Filters
  otherFilters?: Filters
  back?: Search
  results?: Discovery
  offered?: Discovery
  /** The filters open (#2770): the facets, or `facet` over them. */
  editing?: boolean
  facet?: string
  /** The facet opened straight from its chip in Explorar's row (#2770):
   * Back goes to Explorar. */
  straight?: boolean
  /** The filters she just left (#2918): 'filters' for Filtros, or the facet
   * of the chip that opened them. The TV's focus goes back there. */
  returned?: string
  /** What she chose on the filters' screens, before Ver N títulos. */
  draft?: FilterDraft
  focusSearch?: boolean
  highlight?: string
  query: string
  films?: readonly Film[]
  status?: 'pending' | 'slow' | 'failed' | 'short'
  /** The read this search waits on (#2711). */
  request?: number
}

/** The filters' screens, between Filtros and Ver N títulos (#2770): what
 * she chose, the names a search found for it, and the facet she last left,
 * where the D-pad lands back. */
export type FilterDraft = {
  filters: Filters
  found: readonly Option[]
  last?: string
}

export type TitleSearchField = {
  label: string
  placeholder: string
  value: string
  change: (text: string) => void
  search: (text?: string) => void
}

export function TitleSearch({
  value,
  change,
  submit,
  children,
}: {
  value: string
  change: (text: string) => void
  submit: (text: string) => void
  children: (field: TitleSearchField) => ReactNode
}) {
  return children({
    label: 'Buscar no Catálogo',
    placeholder: 'Buscar um título',
    value,
    change,
    search: (text = value) => submit(text.trim()),
  })
}

export function titleFilters(filters: Filters, text: string): Filters {
  const { cursor: _, q: _query, ...rest } = filters
  const q = text.trim()
  return q ? { ...rest, q } : rest
}

export function canExpand(filters: Filters, page: Discovery) {
  return (
    !page.films.length &&
    !page.next &&
    !!filters.q?.trim() &&
    Object.keys(filters).some(
      (key) => !['tipo', 'grupo', 'q', 'cursor'].includes(key),
    )
  )
}

/** Expanding the query never changes who is watching or the selected kind. */
export function catalogSearch({ q, tipo, grupo }: Filters): Filters {
  return { ...(q && { q }), ...(tipo && { tipo }), ...(grupo && { grupo }) }
}

/** A Destaque survives both selection and removal, but not a change of kind. */
export function preferredHighlight(
  chrome: Discovery['chrome'],
  key: string | undefined,
  television: boolean,
) {
  return television && key && chrome?.shelves?.some((item) => item.key === key)
    ? key
    : undefined
}

/** Explorar opens on its cards, without the keyboard (#2885); Buscar opens on
 * it. TV has its own Buscar in the rail. */
export function searchEntry(search: Search, television: boolean) {
  if (search.focusSearch) return 'focus'
  if (search.filters && television && !search.query) return 'shortcut'
  if (search.filters) return 'field'
  return !search.films?.length && !search.query ? 'focus' : 'field'
}

export const searchable = (text: string): string[] =>
  text
    .normalize('NFD')
    .toLowerCase()
    .match(/[\p{L}\p{N}]/gu) ?? []

export const searchesCatalog = (chars: string[]) => chars.length >= 2

/** A search result's line: its original title when it differs, its kind
 * and its year. */
export function titleDetail(item: Film) {
  return [
    item.originalTitle !== item.title && item.originalTitle,
    item.kind === 'show' ? 'Série' : 'Filme',
    item.year,
  ]
    .filter(Boolean)
    .join(' · ')
}

/** The shortcut to the kind of the title leading the Catálogo, when the
 * page is of the other one: Filmes and Séries trade places; Todos and
 * Anime already hold both (#2714). */
export function otherKind(
  results: readonly Film[],
  tipo: string | undefined,
): { label: string; tipo: 'filme' | 'serie' } | undefined {
  const [best] = results
  if (!best || (tipo !== 'filme' && tipo !== 'serie')) return
  if ((best.kind === 'show') === (tipo === 'serie')) return
  return tipo === 'serie'
    ? { label: 'Ver em Filmes', tipo: 'filme' }
    : { label: 'Ver em Séries', tipo: 'serie' }
}

/** The query a search leads to: the Galeria's, so a search from a
 * Destaque of its own (Lançamentos, #2716) leaves it. */
export function galleryText(current: Filters, text: string): Filters {
  const { cursor: _, q: _q, destaque: _d, ...filters } = current
  return searchesCatalog(searchable(text)) ? { ...filters, q: text } : filters
}

function switchGallery(current: Filters, previous: Filters): Filters {
  const { grupo: _, ...saved } = previous
  return galleryText(
    {
      ...saved,
      ...(current.grupo && { grupo: current.grupo }),
    },
    current.q ?? '',
  )
}

/** The query of the kind `tipo` names (#2714), from the page `current`:
 * the filters she left that kind with on this visit (`left`, when they are
 * that kind's), else the ones the device kept, else the kind alone. The
 * group and the title of the page stay. */
export function switchKind(
  current: Filters,
  tipo: string | undefined,
  { memory = {}, left }: { memory?: CatalogMemory; left?: Filters },
): Filters {
  const target = catalogKind(tipo ? { tipo } : {})
  const saved =
    left && catalogKind(left) === target
      ? left
      : restoreCatalog(memory, { grupo: current.grupo ?? '' }, target)
  return switchGallery(current, saved)
}

/** The query of a chip of Explorar's row. A kind comes with its own
 * filters, Todos too when she leaves a Destaque of its own (#2868), whose
 * query names no kind; a shelf (`highlight`) and a filter apply as they
 * are. */
export function chipVisit(
  current: Filters,
  next: Filters,
  kept: { memory?: CatalogMemory; left?: Filters },
  highlight?: string,
): Filters {
  const kind = current.destaque
    ? highlight === undefined
    : current.tipo !== next.tipo
  return kind ? switchKind(current, next.tipo, kept) : next
}

export function clearGallery({ grupo, tipo, ordem, q }: Filters): Filters {
  return {
    ...(grupo && { grupo }),
    ...(tipo && { tipo }),
    ...(ordem && { ordem }),
    ...(q && { q }),
  }
}

export function galleryVisit(
  search: Search | undefined,
  filters: Filters,
  text?: string,
) {
  const origin = search?.filters ? search : search?.back
  const previous = origin?.filters
  const sameGroup = previous?.grupo === filters.grupo
  const switched = previous && previous.tipo !== filters.tipo
  const back =
    !search?.filters && search?.back
      ? search
      : switched && search
        ? {
            ...search,
            editing: false,
            facet: undefined,
            straight: undefined,
            draft: undefined,
            back: undefined,
          }
        : search?.back
  return {
    ...(origin?.rating && { rating: { person: origin.rating.person } }),
    query: text ?? filters.q ?? '',
    filters,
    // A Destaque of its own is no kind to come back to (#2868).
    otherFilters:
      switched && !previous.destaque ? previous : origin?.otherFilters,
    back: sameGroup ? back : undefined,
  }
}

export function keyboardGallery(search: Search) {
  const origin = search.back
  if (!origin?.filters || !search.films?.length) return
  const current = galleryText(origin.filters, search.query)
  if (!current.q) return
  const other = otherKind(search.films, current.tipo)
  return {
    label: other?.label ?? 'Ver na galeria',
    filters: other
      ? switchKind(current, other.tipo, {
          memory: origin.memory,
          left: origin.otherFilters,
        })
      : current,
  }
}

export function pressSearchKey(field: TitleSearchField, key: string) {
  if (key === 'submit') return field.search()
  if (key === 'clear') return field.change('')
  if (key === 'delete')
    return field.change(Array.from(field.value).slice(0, -1).join(''))
  if (field.value.length < 120)
    field.change(field.value + (key === 'space' ? ' ' : key))
}
