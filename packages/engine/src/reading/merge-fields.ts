import { LIST_FILTER_FIELDS } from '../catalog/list-filter-fields.ts'
import type { ListFilter, ListFilters } from '../catalog/list-filters.ts'
import type { ReadFields } from './reader.ts'

// How a reading's items make its request, and how the web puts a reading, a Programa or a Casa's Padrões on a
// request (#184). Pure, with no Effect nor database: the browser fills O que assistir? from a Casa's chip with it
// (#1578), through the `@filmes/engine/merge-fields` entry.

const LISTS = [
  'attendees',
  'moods',
  'noMoods',
  'onlyMoods',
  'tags',
  'onlyTags',
  'similar',
  'withPeople',
] as const

/** Each side's lists joined, in order and each value once. */
const mergeListFilters = (into: ListFilters, part: ListFilters) => {
  const side = (a: ListFilter | undefined, b: ListFilter | undefined) => {
    if (a === undefined || b === undefined) return a ?? b
    const merged: Record<string, ReadonlyArray<string | number>> = {}
    for (const field of LIST_FILTER_FIELDS) {
      const values = [
        ...((a[field] ?? []) as ReadonlyArray<string | number>),
        ...((b[field] ?? []) as ReadonlyArray<string | number>),
      ]
      if (values.length > 0) merged[field] = [...new Set(values)]
    }
    return merged as ListFilter
  }
  const include = side(into.include, part.include)
  const exclude = side(into.exclude, part.exclude)
  return {
    ...(include !== undefined && { include }),
    ...(exclude !== undefined && { exclude }),
  }
}

/** `part` over `into`: a list joined to the one there, in order and each
 * value once (the services of Só o que temos too, and each side of the
 * Filtros de lista, #1073); the Painel slider by slider; any other field,
 * `part`'s when it has one. How a reading's
 * items make its request, and how the web puts a reading on a request. */
export const mergeReadFields = <R extends ReadFields>(
  into: R,
  part: ReadFields,
): R => {
  const lists: { [K in (typeof LISTS)[number]]?: ReadonlyArray<string> } = {}
  for (const key of LISTS) {
    const before = into[key]
    const added = part[key]
    if (before && added) lists[key] = [...new Set([...before, ...added])]
  }
  const services = [
    ...(into.onlyOurs?.services ?? []),
    ...(part.onlyOurs?.services ?? []),
  ]
  return {
    ...into,
    ...part,
    ...lists,
    ...(into.panel &&
      part.panel && { panel: { ...into.panel, ...part.panel } }),
    ...(into.filters &&
      part.filters && {
        filters: mergeListFilters(into.filters, part.filters),
      }),
    ...(into.onlyOurs &&
      part.onlyOurs && {
        onlyOurs:
          services.length > 0 ? { services: [...new Set(services)] } : {},
      }),
  }
}
