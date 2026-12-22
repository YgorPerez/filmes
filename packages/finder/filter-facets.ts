import type { CatalogMemory } from './catalog-memory.ts'
import { pick, type Filters, type Group, type Option } from './discovery.ts'
import { facetSummary } from './filter-navigation.ts'
import { KIND_WORDS } from './kind-choices.ts'
import { clearGallery, switchKind } from './title-search.ts'

// What the app's two filter screens show (#2770, spec #2709 D7): the facets,
// each with a line of what it has on, and one facet's values, included or
// excluded. The same choices the panel of every filter made
// (`DiscoveryFilters`), split in two levels; client-safe, so the node tests
// read it.

/** What a value press needs besides the facet: Incluir/Excluir, and the
 * kind's memory for a switch of Tipo (#2714). */
export type ValueContext = {
  excluding?: boolean
  memory?: CatalogMemory
  otherFilters?: Filters
}

/** A row of the facets' screen: a facet that opens, or, in a group, the
 * switch "Só o que ninguém viu". */
export type FacetRow = {
  key: string
  title: string
  /** What it has on; null with nothing. */
  summary: string | null
  on: boolean
  /** A switch that a press turns, with no screen of its own. */
  toggle?: boolean
}

export type FacetValue = {
  value: string
  label: string
  state: 'include' | 'exclude' | 'none'
}

/** The words of the filter screens, the same on the phone and the TV. */
export const FILTER_SCREEN_WORDS = {
  title: 'Filtros',
  close: 'Fechar',
  back: 'Voltar',
  clear: 'Limpar',
  nobodySaw: 'Só o que ninguém viu',
  include: 'Incluir',
  exclude: 'Excluir',
  selection: 'Ao marcar um valor',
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
      (key === 'tipo' ? KIND_WORDS.all : null)
    return { key, title, summary, on: facetOn(group, filters) }
  })
}

/** One facet's values: its options, those a search found, and any on that
 * neither lists. */
export function facetValues(
  group: Group,
  filters: Filters,
  found: readonly Option[] = [],
): FacetValue[] {
  const { included, excluded } = chosen(group, filters)
  const on = new Set(included)
  const off = new Set(excluded)
  const options = new Map(group.options.map((o) => [o.value, o.label]))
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
      state: on.has(value) ? 'include' : off.has(value) ? 'exclude' : 'none',
    }))
}

/** A press on a value: on or off, included or excluded; a kind switches
 * the Galeria's kind. */
export function chooseValue(
  group: Group,
  filters: Filters,
  value: string,
  { excluding = false, memory, otherFilters }: ValueContext = {},
): Filters {
  if (group.key !== 'tipo') return pick(filters, group, value, excluding)
  const on = filters.tipo === value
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
