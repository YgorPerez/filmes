import type { Group } from './discovery'
import { exploreChrome, type ExploreChrome } from './explore-chrome.ts'
import { FACET_PARAM, facetGallery } from './facet-page.ts'
import type { Facet } from './facet-page.ts'
import { facetSearch } from './facet-search.ts'
import { discoveryGroups } from './filter-groups.ts'
import type { GallerySearch } from './filter-query.ts'

// The filters of the page of a studio, a country or a language in the phone app (#3818): Explorar's own, as the site's
// page has them (`facet-screen.tsx`). No Destaque, no group, its two orders, and not the page's own value, which every
// title there has. The server builds them, as it builds Explorar's (`explore-chrome.ts`).

type Options = Parameters<typeof exploreChrome>[1] &
  Parameters<typeof discoveryGroups>[0]

/** The page's orders, its own first. */
const ORDERS = ['ano', 'votos'] as const

/** What the app asks, in Explorar's query, with only what the page takes: any
 * order but the newest first is the most voted. */
export const facetQuery = ({
  ordem,
  ...filters
}: Record<string, unknown>): GallerySearch =>
  facetGallery(
    facetSearch({ ...filters, ...(ordem !== 'ano' && { ordem: 'votos' }) }),
  )

export function facetChrome(
  search: GallerySearch,
  options: Options,
): ExploreChrome {
  const { sort, ...chrome } = exploreChrome(search, options)
  return {
    ...chrome,
    highlights: [],
    shelves: [],
    ...(sort && {
      sort: {
        ...sort,
        choices: ORDERS.flatMap((order) =>
          sort.choices.filter(({ key }) => key === order),
        ),
      },
    }),
  }
}

/** The Parecidos of a title (#3841) have one kind and one order. */
export function similarChrome(
  search: GallerySearch,
  options: Options,
): ExploreChrome {
  const { sort: _order, ...chrome } = exploreChrome(search, options)
  return { ...chrome, kinds: [], highlights: [], shelves: [] }
}

export const facetGroups = (options: Options, { kind, id }: Facet): Group[] =>
  discoveryGroups(options, []).map((group) => {
    if (group.key === 'ordem')
      return {
        ...group,
        options: ORDERS.flatMap((order) =>
          group.options.filter(({ value }) => value === order),
        ),
      }
    return group.key === FACET_PARAM[kind]
      ? { ...group, options: group.options.filter(({ value }) => value !== id) }
      : group
  })
