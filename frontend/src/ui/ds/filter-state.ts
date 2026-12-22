const number = (n: number) => n.toLocaleString('pt-BR')

export const FILTER_SHEET = {
  title: 'Filtros',
  clearAll: 'Limpar tudo',
  clearGroup: 'Limpar',
  hint: 'Um toque inclui, outro exclui, três voltam ao normal.',
  included: 'Incluído',
  excluded: 'Excluído',
  counting: 'Contando…',
  showAll: (n: number) => `Ver todos os ${number(n)}`,
  showFewer: 'Ver menos',
  /** The footer's button: what a tap does, and how many it leaves. `use`,
   * the sheet fills a form (Nova Sessão), nothing is shown yet; `upTo`, a
   * filter the count leaves out is on (a streaming service), so the
   * number is the most it can be. */
  apply: (
    n: number,
    noun: { one: string; many: string; none?: string },
    { use = false, upTo = false }: { use?: boolean; upTo?: boolean } = {},
  ) =>
    n === 0
      ? `${noun.none ?? `Nenhum ${noun.one}`} com esses filtros`
      : `${use ? 'Usar filtros · ' : 'Ver '}${upTo ? 'até ' : ''}${number(n)} ${n === 1 ? noun.one : noun.many}`,
  /** The group's count of values on, beside its title: the included
   * "escolhidos", the excluded "excluídos" (#1227), never an exclusion
   * called a choice. */
  groupCount: (included: number, excluded: number) =>
    [
      included > 0 &&
        (included === 1 ? '1 escolhido' : `${number(included)} escolhidos`),
      excluded > 0 &&
        (excluded === 1 ? '1 excluído' : `${number(excluded)} excluídos`),
    ]
      .filter(Boolean)
      .join(' · '),
}

/** The filters as a plain form, before the script runs (#989). */
export const FILTER_FIELDS = {
  hint: 'O visto inclui, o círculo cortado exclui. Toque no nome para voltar a tanto faz.',
  /** Each way's name for the screen reader: "Incluir Drama". */
  includeOf: (label: string) => `Incluir ${label}`,
  excludeOf: (label: string) => `Excluir ${label}`,
  anyOf: (label: string) => `Tanto faz ${label}`,
  /** Beside a folded group's title: how many values, and how many on. */
  folded: (n: number, on: number) =>
    on === 0
      ? `${number(n)} opções`
      : `${number(n)} opções · ${on === 1 ? '1 marcada' : `${number(on)} marcadas`}`,
}

// What a filter sheet holds (#986, map #985): for each list filter (genre, Clima, country...), the values the person
// included and the ones she excluded. A value that is in neither is "nothing", the default. A tap moves a chip one
// step along the seat map: free, mine (included), taken (excluded), free again.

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

/** One tap on a group's value: the seat map's next state, or, in a group
 * that only includes, on and off. */
export const tapValue = (
  group: {
    readonly id: string
    readonly includeOnly?: boolean
    readonly selection?: 'include' | 'exclude'
  },
  filters: FilterState,
  value: string,
) =>
  cycle(
    filters,
    group.id,
    value,
    group.includeOnly ? 'include' : group.selection,
  )

/** One tap on a chip. */
export function cycle(
  filters: FilterState,
  group: string,
  value: string,
  selection?: 'include' | 'exclude',
): FilterState {
  const current = stateOf(filters, group, value)
  return setState(
    filters,
    group,
    value,
    selection
      ? current === 'none'
        ? selection
        : 'none'
      : nextTriState(current),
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

type ActiveFilter = {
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
