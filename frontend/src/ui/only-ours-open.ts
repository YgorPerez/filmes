import type { FilterState } from './ds/filter-state'

/** Whether the Onde step opens on Só o que temos for what the request
 * filters already: a service in or out, an offer type. */
export const oursOpen = (
  filters: { readonly state: FilterState },
  asked: { readonly filters?: { readonly offerTypes?: readonly unknown[] } },
) =>
  filters.state.services !== undefined ||
  (asked.filters?.offerTypes?.length ?? 0) > 0
