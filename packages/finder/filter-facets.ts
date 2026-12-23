import type { CatalogMemory } from './catalog-memory.ts'
import { pick, type Filters, type Group, type Option } from './discovery.ts'
import type { TriState } from './filter-cycle.ts'
import {
  moreOn,
  quickOver,
  type ExploreChrome,
  type ExploreQuickChip,
  type QuickChipId,
} from './explore-chrome.ts'
import { GALLERY_PARAMS, MAIN_GROUPS, openBelow } from './filter-fields.ts'
import { facetSummary, type FacetSummary } from './filter-navigation.ts'
import { gallerySearch } from './filter-query.ts'
import { KIND_WORDS } from './kind-choices.ts'
import { clearGallery, switchKind } from './title-search.ts'

// What the app's two filter screens show (#2770, spec #2709 D7): the facets,
// each with a line of what it has on, and one facet's values, included or
// excluded; client-safe, so the node tests read it.

/** What a press on Tipo needs besides the facet: the kind's memory
 * (#2714). */
export type ValueContext = {
  memory?: CatalogMemory
  otherFilters?: Filters
}

/** A row of the facets' screen: a facet that opens, or, in a group, the
 * switch "Só o que ninguém viu". */
export type FacetRow = {
  key: string
  title: string
  /** What it has on; null with nothing. */
  summary: FacetSummary | null
  on: boolean
  /** A switch that a press turns, with no screen of its own. */
  toggle?: boolean
}

export type FacetValue = {
  value: string
  label: string
  state: TriState
}

/** The words of the filter screens, the same on the phone and the TV. */
export const FILTER_SCREEN_WORDS = {
  title: 'Filtros',
  close: 'Fechar',
  back: 'Voltar',
  clear: 'Limpar',
  nobodySaw: 'Só o que ninguém viu',
  findOptions: 'Buscar opções',
  narrow: (title: string) => `Buscar em ${title}`,
  /** The one velvet: how many titles the filters leave, live. */
  apply: (total: number | null, upTo = false) =>
    total === null
      ? 'Ver títulos'
      : total === 0
        ? 'Nenhum título com esses filtros'
        : `Ver ${upTo ? 'até ' : ''}${total.toLocaleString('pt-BR')} ${total === 1 ? 'título' : 'títulos'}`,
}

/** A facet's list longer than this gets a field that narrows it. */
export const NARROW_FROM = 12

const values = (field?: string) => (field ? field.split(',') : [])

/** The groups a screen of these filters shows: a group drops what only one
 * person orders (Ordenar, Ano, Lista), and the offer shows only with a
 * service. */
function shown(groups: readonly Group[], filters: Filters) {
  return groups.filter(
    ({ key }) =>
      !(filters.grupo && ['ordem', 'ano', 'lista'].includes(key)) &&
      !(key === 'oferta' && !filters.servico && !filters['sem-servico']),
  )
}

/** The values a facet has on, with its defaults (every free offer, the
 * most voted first). */
function chosen(group: Group, filters: Filters) {
  const { key, exclude } = group
  const fallback =
    key === 'oferta' ? 'assinatura,gratis' : key === 'ordem' ? 'votos' : ''
  return {
    included: values(filters[key] ?? fallback),
    excluded: exclude ? values(filters[exclude]) : [],
  }
}

/** Whether a facet has a value of its own on. */
export function facetOn(group: Group, filters: Filters) {
  return !!filters[group.key] || (!!group.exclude && !!filters[group.exclude])
}

/** The facets' screen, in the groups' order. */
export function facetRows(
  groups: readonly Group[],
  filters: Filters,
  found: readonly Option[] = [],
): FacetRow[] {
  return shown(groups, filters).map((group) => {
    const { key, title } = group
    if (filters.grupo && key === 'visto')
      return {
        key,
        title: FILTER_SCREEN_WORDS.nobodySaw,
        summary: null,
        on: filters.visto !== 'todos',
        toggle: true,
      }
    const { included, excluded } = chosen(group, filters)
    const on = Object.fromEntries([
      ...included.map((v) => [v, 'include'] as const),
      ...excluded.map((v) => [v, 'exclude'] as const),
    ])
    const summary =
      facetSummary([...group.options, ...found], on) ??
      (key === 'tipo'
        ? facetSummary([], { [KIND_WORDS.all]: 'include' })
        : null)
    return { key, title, summary, on: facetOn(group, filters) }
  })
}

/** The facet each quick chip opens (#2770): its key among the groups. */
export const QUICK_FACETS: Readonly<Record<QuickChipId, string>> = {
  genres: GALLERY_PARAMS.genres.include,
  decades: GALLERY_PARAMS.decades.include,
  services: GALLERY_PARAMS.services.include,
  rating: 'nota',
  seen: 'visto',
}

/** The chip Explorar's row shows whole (#2970): the one she just picked, by
 * its own key or its facet's, else the Destaque on, else the kind. */
export function shownChip(
  { kinds, highlights, shelves, quick }: ExploreChrome,
  picked?: string,
) {
  const lists = [...highlights, ...shelves]
  const find = (key?: string) =>
    lists.find((chip) => chip.on && chip.key === key)?.key ??
    quick.find((chip) => chip.on && QUICK_FACETS[chip.id] === key)?.id
  return (
    find(picked) ??
    lists.find((chip) => chip.on)?.key ??
    kinds?.find((chip) => chip.on)?.key
  )
}

/** The order's facet, which Ordenar opens with the size of the posters
 * (#2942): no row of Filtros. */
export const SORT_FACET = 'ordem'

const MAIN_KEYS: readonly string[] = MAIN_GROUPS.map(
  (group) => GALLERY_PARAMS[group].include,
)

/** Filtros' first screen (#2969): the row's quick chips over the draft, the
 * facets open as chips, and the others, a row each, with how many filters
 * are on there. A facet Rápidos has is no row, nor is the order. */
export function firstScreen(
  groups: readonly Group[],
  filters: Filters,
  found: readonly Option[] = [],
  chips: readonly ExploreQuickChip[] = [],
) {
  const { grupo, ...own } = filters
  const search = gallerySearch(own)
  const labelOf = (group: QuickChipId, value: string) =>
    groups
      .find((g) => g.key === QUICK_FACETS[group])
      ?.options.find((option) => option.value === value)?.label ?? value
  // In a group, Já vi is the switch "Só o que ninguém viu".
  const quick = quickOver(
    chips.filter((chip) => !openBelow(chip) && !(grupo && chip.id === 'seen')),
    search,
    labelOf,
  )
  const above = new Set([
    ...MAIN_KEYS,
    SORT_FACET,
    ...quick.map((chip) => QUICK_FACETS[chip.id]),
  ])
  return {
    quick,
    main: groups.filter((group) => MAIN_KEYS.includes(group.key)),
    rows: facetRows(groups, filters, found).filter(
      (row) => !above.has(row.key),
    ),
    more: moreOn(search),
  }
}

/** Todos among the kinds (#2918): the value of no `tipo`. */
const EVERY_KIND = ''

/** One facet's values: its options, those a search found, and any on that
 * neither lists. Tipo starts at Todos, its default. */
export function facetValues(
  group: Group,
  filters: Filters,
  found: readonly Option[] = [],
): FacetValue[] {
  const { included, excluded } = chosen(group, filters)
  const kinds = group.key === 'tipo'
  const on = new Set(kinds && included.length === 0 ? [EVERY_KIND] : included)
  const off = new Set(excluded)
  const options = new Map([
    ...(kinds ? [[EVERY_KIND, KIND_WORDS.all] as const] : []),
    ...group.options.map((o) => [o.value, o.label] as const),
  ])
  for (const o of found)
    if (!options.has(o.value)) options.set(o.value, o.label)
  for (const v of [...included, ...excluded])
    if (!options.has(v)) options.set(v, v)
  return [...options]
    .filter(
      ([value]) => !(filters.grupo && group.key === 'nota' && value === '6'),
    )
    .map(([value, label]) => ({
      value,
      label,
      // As the address reads it: on both sides, a value is excluded.
      state: off.has(value) ? 'exclude' : on.has(value) ? 'include' : 'none',
    }))
}

/** A press on a value: one step along the cycle, or on and off; a kind
 * switches the Galeria's kind, and Todos leaves the one that is on. */
export function chooseValue(
  group: Group,
  filters: Filters,
  value: string,
  { memory, otherFilters }: ValueContext = {},
): Filters {
  if (group.key !== 'tipo') return pick(filters, group, value)
  const every = value === EVERY_KIND
  if (every && !filters.tipo) return filters
  const on = every || filters.tipo === value
  return switchKind(filters, on ? undefined : value, {
    memory,
    left: otherFilters,
  })
}

/** "Só o que ninguém viu" turned. */
export const toggleRow = (group: Group, filters: Filters) =>
  pick(filters, group, 'todos')

/** Limpar on a facet's screen: that facet back to its default. */
export function clearFacet(
  group: Group,
  filters: Filters,
  context: ValueContext = {},
): Filters {
  if (group.key === 'tipo')
    return switchKind(filters, undefined, {
      memory: context.memory,
      left: context.otherFilters,
    })
  const { cursor: _, [group.key]: _on, ...rest } = filters
  const next: Filters = group.exclude
    ? Object.fromEntries(
        Object.entries(rest).filter(([key]) => key !== group.exclude),
      )
    : rest
  if (!next.servico && !next['sem-servico']) delete next.oferta
  return next
}

/** Whether Limpar on the facets' screen has anything to clear. */
export const anyOn = (filters: Filters) =>
  Object.keys(filters).length !== Object.keys(clearGallery(filters)).length

/** Limpar on the facets' screen: every facet, keeping the kind, the order,
 * the words and the group. */
export const clearAll = (filters: Filters) => clearGallery(filters)
