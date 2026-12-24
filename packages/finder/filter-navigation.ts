// The filters on a phone (spec #2709 D7, #2717): two full screens, the
// facets (Rápidos, the main ones open as chips, the others a row each with
// what it has on, #2969), and one facet with every value. Back goes
// up one level: from a facet to the facets, from the facets out. A quick
// chip with many values opens straight into its facet, and Back from it
// still shows the facets. The web's phone layout reads it now; the phone
// and TV app read it with Expo Router (#2770).

export type FilterNavigation =
  | { readonly level: 'closed' }
  | { readonly level: 'facets' }
  | { readonly level: 'facet'; readonly facet: string }

export const CLOSED_FILTERS: FilterNavigation = { level: 'closed' }

/** Filtros, or a quick chip straight into `facet`. */
export const openFilters = (facet?: string): FilterNavigation =>
  facet === undefined ? { level: 'facets' } : { level: 'facet', facet }

/** A facet, from the facets' screen. */
export const openFacet = (
  navigation: FilterNavigation,
  facet: string,
): FilterNavigation =>
  navigation.level === 'facets' ? { level: 'facet', facet } : navigation

/** One level up. */
export const back = (navigation: FilterNavigation): FilterNavigation =>
  navigation.level === 'facet' ? { level: 'facets' } : CLOSED_FILTERS

/** How many values a facet open on the first screen shows before "Ver
 * todos" (#2969). */
export const OPEN_VALUES = 12

/** The values an open facet shows: all when they are few; else the first,
 * and any that is on, which stays in view. */
export const openValues = <T>(
  values: readonly T[],
  isOn: (value: T) => boolean,
): readonly T[] =>
  values.length <= OPEN_VALUES
    ? values
    : values.filter((value, i) => i < OPEN_VALUES || isOn(value))

const number = (n: number) => n.toLocaleString('pt-BR')

/** What the first screen's sections say, the same on every client. */
export const FILTER_WORDS = {
  showAll: (n: number) => `Ver todos os ${number(n)}`,
  /** Beside an open facet's title: the included "escolhidos", the excluded
   * "excluídos" (#1227), never an exclusion called a choice. */
  groupCount: (included: number, excluded: number) =>
    [
      included > 0 &&
        (included === 1 ? '1 escolhido' : `${number(included)} escolhidos`),
      excluded > 0 &&
        (excluded === 1 ? '1 excluído' : `${number(excluded)} excluídos`),
    ]
      .filter(Boolean)
      .join(' · '),
  /** Beside Mais filtros: how many are set there. */
  moreOn: (n: number) => (n === 1 ? '1 ligado' : `${number(n)} ligados`),
}

/** How many names a facet's line shows before "+N". */
const SUMMARY_NAMES = 3

/** A value on in a facet's line: an excluded one is struck through. */
export type FacetPick = { readonly label: string; readonly excluded: boolean }

/** A facet's line on the facets' screen: what is picked in it, the included
 * first, and how many more the line leaves out. `text` is the same line for
 * a screen reader ("Drama, sem Terror"); null with nothing on. */
export type FacetSummary = {
  readonly picks: readonly FacetPick[]
  readonly rest: number
  readonly text: string
}

export function facetSummary(
  options: ReadonlyArray<{ readonly value: string; readonly label: string }>,
  on: Readonly<Record<string, 'include' | 'exclude'>>,
): FacetSummary | null {
  const picked = (side: 'include' | 'exclude') =>
    Object.keys(on)
      .filter((value) => on[value] === side)
      .map((value) => ({
        label: options.find((option) => option.value === value)?.label ?? value,
        excluded: side === 'exclude',
      }))
  return summaryOf([...picked('include'), ...picked('exclude')])
}

/** The line of what is picked, in the order given. */
export function summaryOf(all: readonly FacetPick[]): FacetSummary | null {
  if (all.length === 0) return null
  const picks = all.slice(0, SUMMARY_NAMES)
  const rest = all.length - picks.length
  const names = picks.map(({ label, excluded }) =>
    excluded ? `sem ${label}` : label,
  )
  return {
    picks,
    rest,
    text: names.join(', ') + (rest > 0 ? ` +${rest}` : ''),
  }
}
