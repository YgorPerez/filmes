import type { ReactNode } from 'react'

import type { Discovery, Filters } from './discovery'
import type { CatalogMemory } from './catalog-memory'
import type { Film } from './screens'

export type Search = {
  memory?: CatalogMemory
  filters?: Filters
  results?: Discovery
  offered?: Discovery
  editing?: boolean
  focusSearch?: boolean
  highlight?: string
  fromHome?: boolean
  query: string
  films?: readonly Film[]
  status?: 'pending' | 'slow' | 'failed' | 'short'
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

/** Only the first tap from Home requests the keyboard. TV has its own Buscar in the rail. */
export function searchEntry(search: Search, television: boolean) {
  if (search.focusSearch) return 'focus'
  if (search.filters && television && !search.query) return 'shortcut'
  if (search.filters) return search.fromHome ? 'focus' : 'field'
  return !search.films?.length && !search.query ? 'focus' : 'field'
}
