import {
  excludeOf,
  pick,
  type Filters,
  type Group,
  type Option,
} from './discovery.ts'
import type { TriState } from './filter-cycle.ts'
import type { ExploreChrome, QuickChipId } from './explore-chrome.ts'
import { ALL_TAGS_PARAM, GALLERY_PARAMS, KIND_PARAM } from './filter-fields.ts'
import { singleKind } from './kind-choices.ts'
import { asOn, optionOf } from './option-names.ts'
import { clearGallery } from './title-search.ts'

// What Filtros knows of one filter, on every client (#2770, spec #2709 D7;
// #3176): its values, included or excluded, and how it goes off. What goes
// where is `filter-layout.ts`. Client-safe, so the node tests read it.

export type FacetValue = {
  value: string
  label: string
  state: TriState
}

/** Filtros over the Parecidos of a title (#3841), which have one kind and one
 * order. */
export const similarGroups = <G extends { readonly key: string }>(
  groups: readonly G[],
) => groups.filter(({ key }) => key !== 'ordem' && key !== KIND_PARAM.include)

const NOUNS = {
  filme: { one: 'filme', many: 'filmes', none: 'Nenhum filme' },
  serie: { one: 'série', many: 'séries', none: 'Nenhuma série' },
  both: { one: 'título', many: 'títulos', none: 'Nenhum título' },
}

/** The words of the filter screens, the same on the phone and the TV. */
export const FILTER_SCREEN_WORDS = {
  title: 'Filtros',
  close: 'Fechar',
  back: 'Voltar',
  clear: 'Limpar',
  nobodySaw: 'Só o que ninguém viu',
  /** The one velvet: how many titles the filters leave, live, called films
   * or séries when they leave one kind alone, as on the site. */
  apply: (total: number | null, filters: Filters = {}, upTo = false) => {
    const { one, many, none } = NOUNS[singleKind(filters) ?? 'both']
    if (total === null) return `Ver ${many}`
    if (total === 0) return `${none} com esses filtros`
    const count = total.toLocaleString('pt-BR')
    return `Ver ${upTo ? 'até ' : ''}${count} ${total === 1 ? one : many}`
  },
}

const TAG = GALLERY_PARAMS.tags.include

const values = (field?: string) => (field ? field.split(',') : [])

/** The groups a screen of these filters shows: a group drops what only one
 * person orders (Ordenar, Lista), the offer shows only with a service, and
 * "all of the tags" only beside them. */
export function shownGroups(groups: readonly Group[], filters: Filters) {
  return groups.filter(
    ({ key }) =>
      !(filters.grupo && ['ordem', 'lista'].includes(key)) &&
      !(key === ALL_TAGS_PARAM && !groups.some((group) => group.key === TAG)) &&
      !(key === 'oferta' && !filters.servico && !filters['sem-servico']),
  )
}

/** The values a facet has on, with its defaults (every free offer, the
 * most voted first). */
function chosen(group: Group, filters: Filters) {
  const { key } = group
  const exclude = excludeOf(group)
  const fallback =
    key === 'oferta' ? 'assinatura,gratis' : key === 'ordem' ? 'votos' : ''
  return {
    included: values(filters[key] ?? fallback),
    excluded: exclude ? values(filters[exclude]) : [],
  }
}

/** Whether a facet has a value of its own on. */
export function facetOn(group: Group, filters: Filters) {
  return !!filters[group.key] || !!filters[excludeOf(group) ?? '']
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
  const lists = [...highlights, ...shelves].filter(
    (chip) => chip.on || chip.state === 'exclude',
  )
  const kind = (key?: string) =>
    kinds?.find(
      (chip) =>
        (chip.on || chip.state === 'exclude') &&
        (key === undefined || chip.key === key),
    )?.key
  const find = (key?: string) =>
    lists.find((chip) => chip.key === key)?.key ??
    // One that goes around in place stays in sight as it goes off (#3173).
    quick.find((chip) => chip.next && chip.id === key)?.id ??
    quick.find((chip) => chip.on && QUICK_FACETS[chip.id] === key)?.id
  return (
    find(picked) ??
    (picked === undefined ? undefined : kind(picked)) ??
    lists[0]?.key ??
    kind()
  )
}

/** The order's facet, which Ordenar opens with the size of the posters
 * (#2942): no row of Filtros. */
export const SORT_FACET = 'ordem'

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
  const listed = asOn(group.options, [...included, ...excluded])
  const options = new Map(listed.map((o) => [o.value, o.label] as const))
  for (const o of found)
    if (!options.has(o.value)) options.set(o.value, o.label)
  for (const v of [...included, ...excluded])
    if (!options.has(v)) options.set(v, optionOf(listed, v)?.label ?? v)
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

/** "Só o que ninguém viu" turned. */
export const toggleRow = (group: Group, filters: Filters) =>
  pick(filters, group, 'todos')

/** A facet off, the others as they are. */
export function clearFacet(group: Group, filters: Filters): Filters {
  const { cursor: _, [group.key]: _on, ...rest } = filters
  const next: Filters = Object.fromEntries(
    Object.entries(rest).filter(([key]) => key !== excludeOf(group)),
  )
  if (!next.servico && !next['sem-servico']) delete next.oferta
  return next
}

/** Limpar on the facets' screen: every facet, keeping the kind, the order,
 * the words and the group. */
export const clearAll = (filters: Filters) => clearGallery(filters)
