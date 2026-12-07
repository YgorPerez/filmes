// What a filter sheet holds (#986, map #985): for each list filter (genre,
// Clima, country...), the values the person included and the ones she
// excluded. A value that is in neither is "nothing", the default. A tap
// moves a chip one step along the seat map: free, mine (included), taken
// (excluded), free again.

export type TriState = 'include' | 'exclude' | 'none'

/** Per group, per value: included or excluded. Absent is `none`. */
export type FilterState = Readonly<
  Record<string, Readonly<Record<string, Exclude<TriState, 'none'>>>>
>

export const EMPTY_FILTERS: FilterState = {}

/** The next state of a chip on a tap. */
export function nextTriState(state: TriState): TriState {
  if (state === 'none') return 'include'
  if (state === 'include') return 'exclude'
  return 'none'
}

export function stateOf(
  filters: FilterState,
  group: string,
  value: string,
): TriState {
  return filters[group]?.[value] ?? 'none'
}

/** The filters with one value set; `none` takes it out, and a group left
 * empty goes too. */
export function setState(
  filters: FilterState,
  group: string,
  value: string,
  state: TriState,
): FilterState {
  const { [value]: _, ...others } = filters[group] ?? {}
  const values = state === 'none' ? others : { ...others, [value]: state }
  const { [group]: __, ...groups } = filters
  return Object.keys(values).length === 0
    ? groups
    : { ...groups, [group]: values }
}

/** One tap on a chip. */
export function cycle(
  filters: FilterState,
  group: string,
  value: string,
): FilterState {
  return setState(
    filters,
    group,
    value,
    nextTriState(stateOf(filters, group, value)),
  )
}

/** How many values are on in a group, or in all of them. */
export function activeCount(filters: FilterState, group?: string): number {
  const groups =
    group === undefined ? Object.values(filters) : [filters[group] ?? {}]
  return groups.reduce((n, values) => n + Object.keys(values).length, 0)
}

/** The filters without one group (its own "Limpar"). */
export function clearGroup(filters: FilterState, group: string): FilterState {
  const { [group]: _, ...others } = filters
  return others
}

export type ActiveFilter = {
  group: string
  value: string
  state: Exclude<TriState, 'none'>
}

/** Every value that is on, in the order the groups and values were set,
 * for the band of active filters over the results. */
export function activeFilters(filters: FilterState): ActiveFilter[] {
  return Object.entries(filters).flatMap(([group, values]) =>
    Object.entries(values).map(([value, state]) => ({ group, value, state })),
  )
}
