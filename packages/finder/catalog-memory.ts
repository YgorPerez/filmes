import { discoverySearch } from './filter-query.ts'
import { kindSlot, slotKinds, type KindSlot } from './kind-choices.ts'
import type { Filters } from './discovery'
import type { Search } from './title-search'

/** Each combination of kinds keeps its filters in a slot of its own
 * (#3172), as on the web. The slot she was last on is `kind`: `last` held
 * `filme` for the films' default, which would keep her from every kind. */
export type CatalogMemory = Partial<Record<KindSlot, Filters>> & {
  kind?: KindSlot
}

function choices(filters: Filters) {
  const { q: _, ...saved } = discoverySearch(filters)
  return Object.fromEntries(
    Object.entries(saved).map(([key, value]) => [key, String(value)]),
  )
}

/** The filters the slot `target` was left with. The live group always
 * comes from the unlocked profiles. */
export function restoreCatalog(
  memory: CatalogMemory,
  current: Filters,
  target: KindSlot = memory.kind ?? 'todos',
): Filters {
  const group: Filters = current.grupo ? { grupo: current.grupo } : {}
  return {
    ...choices({
      ...(current.grupo ? {} : memory[target]),
      ...group,
      tipo: '',
      'sem-tipo': '',
      ...slotKinds(target),
    }),
    ...group,
    ...(current.q && { q: current.q }),
  }
}

function rememberCatalog(
  memory: CatalogMemory,
  current: Filters,
  next: Filters,
) {
  // A Destaque of its own (Lançamentos) is no filter of a kind (#2868).
  if (next.grupo || current.grupo || next.destaque) return memory
  // Out of one, only the kind changes: the slot keeps what it had, and the
  // first filter she touches there writes it.
  if (current.destaque) return { ...memory, kind: kindSlot(next) }
  const saved = choices(next)
  if (JSON.stringify(saved) === JSON.stringify(choices(current))) return memory
  const kind = kindSlot(next)
  return { ...memory, kind, [kind]: saved }
}

/** The filters a Destaque of its own leads to: its list, or, tapped off,
 * the kind she was last on, as she left it (#2868). */
export const highlightVisit = (memory: CatalogMemory, next: Filters) =>
  next.destaque ? next : restoreCatalog(memory, next)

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
