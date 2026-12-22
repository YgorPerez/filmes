import type { ReactNode } from 'react'

import type { tvTitleSearch } from './tv-title-search'
import type { Discovery, Filters } from './discovery'
import type { CatalogMemory } from './catalog-memory'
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
  editing?: boolean
  focusSearch?: boolean
  highlight?: string
  fromHome?: boolean
  query: string
  films?: readonly Film[]
  status?: 'pending' | 'slow' | 'failed' | 'short'
  /** The read this search waits on (#2711). */
  request?: number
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

export const galleryHeading = (type?: string) =>
  `${type === 'serie' ? 'Séries' : 'Filmes'} na galeria`

export const searchable = (text: string): string[] =>
  text
    .normalize('NFD')
    .toLowerCase()
    .match(/[\p{L}\p{N}]/gu) ?? []

export const searchesCatalog = (chars: string[]) => chars.length >= 2

export const suggestionHeading = 'Sugestões do Catálogo'

export function suggestionDetail(item: Film) {
  return [
    item.originalTitle !== item.title && item.originalTitle,
    item.kind === 'show' ? 'Série' : 'Filme',
    item.year,
  ]
    .filter(Boolean)
    .join(' · ')
}

export function otherKind(suggestions: readonly Film[], shows: boolean) {
  const [best] = suggestions
  if (!best || (best.kind === 'show') === shows) return
  return shows ? 'Ver em Filmes' : 'Ver em Séries'
}

export function galleryLimit(
  best: Film,
  films: readonly Film[],
  shows: boolean,
) {
  if (
    (best.kind === 'show') !== shows ||
    films.some((item) => item.id === best.id)
  )
    return
  return `Com os filtros atuais, “${best.title}” não aparece nesta página.`
}

export function galleryText(current: Filters, text: string): Filters {
  const { cursor: _, q: _q, ...filters } = current
  return searchesCatalog(searchable(text)) ? { ...filters, q: text } : filters
}

export function switchGallery(current: Filters, previous?: Filters): Filters {
  const { grupo: _, ...saved } =
    previous ?? (current.tipo === 'serie' ? {} : { tipo: 'serie' })
  return galleryText(
    {
      ...saved,
      ...(current.grupo && { grupo: current.grupo }),
    },
    current.q ?? '',
  )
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
        ? { ...search, editing: false, back: undefined }
        : search?.back
  return {
    ...(origin?.rating && { rating: { person: origin.rating.person } }),
    query: text ?? filters.q ?? '',
    filters,
    otherFilters: switched ? previous : origin?.otherFilters,
    back: sameGroup ? back : undefined,
  }
}

export function keyboardGallery(search: Search) {
  const origin = search.back
  if (!origin?.filters || !search.films?.length) return
  const current = galleryText(origin.filters, search.query)
  if (!current.q) return
  const label = otherKind(search.films, current.tipo === 'serie')
  return {
    label: label ?? 'Ver na galeria',
    filters: label ? switchGallery(current, origin.otherFilters) : current,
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
