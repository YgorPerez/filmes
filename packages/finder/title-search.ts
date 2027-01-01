import type { CalendarSearch } from './episode-calendar'
import type { ReactNode } from 'react'

import type { tvTitleSearch, TvSuggestion } from './tv-title-search'
import type { Discovery, Filters, Option } from './discovery'
import { type CatalogMemory, restoreCatalog } from './catalog-memory.ts'
import {
  GALLERY_KINDS,
  type GalleryKind,
  KIND_WORDS,
  kindFields,
  kindSlot,
  ofKinds,
} from './kind-choices.ts'
import type { Film } from './screens'

export type Search = {
  calendar?: CalendarSearch
  broadcast?: string
  rating?: { person: string; film?: Film }
  memory?: CatalogMemory
  live?: ReturnType<typeof tvTitleSearch>
  suggestions?: Promise<readonly TvSuggestion[]>
  suggestion?: Filters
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
  status?: 'pending' | 'failed' | 'short'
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
  live?: boolean
  label: string
  placeholder: string
  value: string
  change: (text: string) => void
  search: (text?: string) => void
}

export function TitleSearch({
  live,
  value,
  change,
  submit,
  children,
}: {
  value: string
  change: (text: string) => void
  submit: (text: string) => void
  live?: boolean
  children: (field: TitleSearchField) => ReactNode
}) {
  return children({
    live,
    label: 'Buscar no Catálogo',
    placeholder: 'Buscar um título',
    value,
    change,
    search: (text = value) => submit(text.trim()),
  })
}

/** The TV keyboard draft between field commits. */
export function keyboardField(
  field: TitleSearchField,
  suggestion?: string,
): TitleSearchField {
  let requested = suggestion?.trim()
  const draft: TitleSearchField = {
    ...field,
    value: suggestion ?? field.value,
    change(value) {
      requested = field.live ? value.trim() : undefined
      draft.value = value
      field.change(value)
    },
    search(value = draft.value) {
      // A live edit or suggestion already started its read. The previous
      // submit handler still sees the old query until the field commits.
      const query = value.trim()
      if (query === requested) return
      // The IME can undo a pending edit back to the committed query.
      // Submit would skip it, leaving the pending edit in charge.
      if (field.live && requested !== undefined) return draft.change(query)
      // Share a live retry only until the next committed field.
      requested = field.live ? query : undefined
      draft.value = value
      field.search(value)
    },
  }
  return draft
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
      (key) => !['tipo', 'sem-tipo', 'grupo', 'q', 'cursor'].includes(key),
    )
  )
}

/** Expanding the query never changes who is watching or the selected kind. */
export function catalogSearch(filters: Filters): Filters {
  const { q, grupo } = filters
  return { ...(q && { q }), ...kindFields(filters), ...(grupo && { grupo }) }
}

/** The chip she pressed keeps the TV's focus, on or off, so OK walks its
 * states (#3172); a Destaque's only while the row has it. */
export function preferredHighlight(
  chrome: Discovery['chrome'],
  key: string | undefined,
  television: boolean,
) {
  const keys = [
    ...[...(chrome?.kinds ?? []), ...(chrome?.shelves ?? [])].map((c) => c.key),
    // A quick chip that goes around in place: Já vi (#3173).
    ...(chrome?.quick ?? []).filter((c) => c.next).map((c) => c.id),
  ]
  return television && keys.some((each) => each === key) ? key : undefined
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

/** The shortcut to the kind of the title leading the Catálogo, when the
 * page leaves it out (#2714): an anime's is Anime (#3189). A page that holds
 * the title has none. */
export function otherKind(
  results: readonly Film[],
  filters: Filters,
): { label: string; tipo: GalleryKind } | undefined {
  const [best] = results
  if (!best || ofKinds([best], filters).length) return
  const tipo = best.anime ? 'anime' : best.kind === 'show' ? 'serie' : 'filme'
  return { label: `Ver em ${KIND_WORDS[tipo]}`, tipo }
}

/** The query a search leads to: the Galeria's, so a search from a
 * Destaque of its own (Lançamentos, #2716) leaves it. */
export function galleryText(current: Filters, text: string): Filters {
  const { cursor: _, q: _q, destaque: _d, ...filters } = current
  return searchesCatalog(searchable(text)) ? { ...filters, q: text } : filters
}

/** Before two letters the gallery still asks for the exact same page.
 * Keep it mounted unless editing removes a highlight, cursor or query. */
export function localGalleryEdit(
  search: Search,
  query: string,
): Search | undefined {
  const { filters } = search
  if (
    !filters ||
    !search.results ||
    search.status ||
    filters.cursor ||
    filters.destaque ||
    filters.q ||
    searchesCatalog(searchable(query))
  )
    return
  return { ...search, query }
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

/** The query of the kinds of `kinds` (#2714, #3172), from the page
 * `current`: the filters she left them with on this visit (`left`, when
 * they are of the same kinds), else the ones the device kept, else the kinds
 * alone. The group and the title of the page stay. */
export function switchKind(
  current: Filters,
  kinds: Filters,
  { memory = {}, left }: { memory?: CatalogMemory; left?: Filters },
): Filters {
  const target = kindSlot(kinds)
  const saved =
    left && kindSlot(left) === target
      ? left
      : restoreCatalog(memory, { grupo: current.grupo ?? '' }, target)
  return switchGallery(current, saved)
}

/** The query of a chip of Explorar's row, `key` its own. A kind comes with
 * the filters of the kinds it leaves on, also out of a Destaque of its own
 * (#2868), one that keeps no kind of its own; a shelf and a filter apply as they
 * are. */
export function chipVisit(
  current: Filters,
  next: Filters,
  kept: { memory?: CatalogMemory; left?: Filters },
  key?: string,
): Filters {
  // The kinds inside the Lançamentos cut its own list (#4086).
  if (next.destaque) return next
  const kind = current.destaque
    ? key === undefined || GALLERY_KINDS.some((each) => each === key)
    : kindSlot(current) !== kindSlot(next)
  return kind ? switchKind(current, next, kept) : next
}

export function clearGallery(filters: Filters): Filters {
  const { grupo, ordem, q } = filters
  return {
    ...(grupo && { grupo }),
    ...kindFields(filters),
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
  const switched = previous && kindSlot(previous) !== kindSlot(filters)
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
  if (search.suggestion || !origin?.filters || !search.films?.length) return
  const current = galleryText(origin.filters, search.query)
  if (!current.q) return
  const other = otherKind(search.films, current)
  return {
    label: other?.label ?? 'Ver na galeria',
    filters: other
      ? switchKind(
          current,
          { tipo: other.tipo },
          {
            memory: origin.memory,
            left: origin.otherFilters,
          },
        )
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
