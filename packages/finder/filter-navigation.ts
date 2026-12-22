// The filters on a phone (spec #2709 D7, #2717): two full screens, the
// facets with what each has on, and one facet with its values. Back goes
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

/** How many names a facet's line shows before "+N". */
const SUMMARY_NAMES = 3

/** A facet's line on the facets' screen: the included, then the excluded
 * ("sem Terror"); null with nothing on. */
export function facetSummary(
  options: ReadonlyArray<{ readonly value: string; readonly label: string }>,
  on: Readonly<Record<string, 'include' | 'exclude'>>,
): string | null {
  const name = (value: string) =>
    options.find((option) => option.value === value)?.label ?? value
  const entries = Object.entries(on)
  const words = [
    ...entries.filter(([, s]) => s === 'include').map(([v]) => name(v)),
    ...entries
      .filter(([, s]) => s === 'exclude')
      .map(([v]) => `sem ${name(v)}`),
  ]
  if (words.length === 0) return null
  const rest = words.length - SUMMARY_NAMES
  return (
    words.slice(0, SUMMARY_NAMES).join(', ') + (rest > 0 ? ` +${rest}` : '')
  )
}
