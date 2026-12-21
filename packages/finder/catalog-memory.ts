import { discoverySearch } from './filter-query.ts'
import type { Filters } from './discovery'
import type { Search } from './title-search'

type Kind = 'filme' | 'serie'
export type CatalogMemory = Partial<Record<Kind, Filters>> & { last?: Kind }

const kind = (filters: Filters): Kind =>
  filters.tipo === 'serie' ? 'serie' : 'filme'

function choices(filters: Filters) {
  const { q: _, ...saved } = discoverySearch(filters)
  return Object.fromEntries(
    Object.entries(saved).map(([key, value]) => [key, String(value)]),
  )
}

/** The live group always comes from the unlocked profiles. */
function restoreCatalog(
  memory: CatalogMemory,
  current: Filters,
  target = memory.last,
): Filters {
  const series = target === 'serie'
  const group: Filters = current.grupo ? { grupo: current.grupo } : {}
  const saved = memory[series ? 'serie' : 'filme']
  return {
    ...choices({
      ...(current.grupo ? {} : saved),
      ...group,
      tipo: series ? 'serie' : '',
    }),
    ...group,
    ...(current.q && { q: current.q }),
  }
}

export function switchCatalog(
  memory: CatalogMemory,
  current: Filters,
  next: Filters,
) {
  return kind(current) === kind(next)
    ? next
    : restoreCatalog(memory, next, kind(next))
}

function rememberCatalog(
  memory: CatalogMemory,
  current: Filters,
  next: Filters,
) {
  if (next.grupo || current.grupo) return memory
  const saved = choices(next)
  if (JSON.stringify(saved) === JSON.stringify(choices(current))) return memory
  const last = kind(next)
  return { ...memory, last, [last]: saved }
}

/** Device storage is optional. An entry from a link already has filters. */
export async function catalogPage(
  call: (action: string, data: Record<string, unknown>) => Promise<unknown>,
  household: string,
  person: string,
  search: Search | undefined,
  filters: Filters,
  save: boolean,
) {
  const key = JSON.stringify([household, person])
  const raw =
    search?.memory ??
    (await call('catalogo-local', { key }).catch(() => undefined))
  const memory: CatalogMemory = raw && typeof raw === 'object' ? raw : {}
  const next = search ? filters : restoreCatalog(memory, filters)
  const updated =
    save && search?.filters
      ? rememberCatalog(memory, search.filters, next)
      : memory
  if (updated !== memory)
    void call('catalogo-local', { key, memory: updated }).catch(() => undefined)
  return { filters: next, memory: updated }
}
