import type { Engine } from '@filmes/engine'
import {
  facetChrome,
  facetGroups,
  facetQuery,
  similarChrome,
} from '@filmes/finder/facet-chrome'
import { similarGroups } from '@filmes/finder/filter-facets'
import { discoveryGroups } from '@filmes/finder/filter-groups'
import { similarSearch, type Within } from '@filmes/finder/similar-list'
import { childLimit } from './child-search'
import { searchWithin } from './child-profile'
import { facetHeader } from './facet-header'
import { galleryPage, type TagsOf } from './people'
import type { Log } from './title-page'

// The page of a studio, a country or an original language for the phone app (#3818), from the reads of the site's
// (#3817): `explorar` with `within`. The Parecidos of a title (#3841) are read the same way, with no header. Only what the profile's age allows is listed, counted or offered (#1957).

/** Her filters, with only what the page takes. */
const queryOf = ({ kind }: Within, filters: Record<string, unknown>) =>
  kind === 'similar' ? similarSearch(filters) : facetQuery(filters)

/** Who reads the page, then everyone else watching. */
export type Watching = readonly [person: string, ...others: string[]]

/** What the page's tags are read under. */
export async function facetTags(
  engine: Engine,
  watching: Watching,
  within: Within,
  filters: Record<string, unknown>,
): Promise<TagsOf> {
  const [person] = watching
  const limit = await childLimit(engine, watching)
  const search = queryOf(within, filters)
  return {
    person,
    within,
    search: limit ? searchWithin(search, limit) : search,
  }
}

const NOWHERE = { page: null, films: [], total: 0, next: null, groups: [] }

/** The page, or what follows its `cursor`; null when the engine failed
 * (logged). */
export async function facetDiscovery(
  engine: Engine,
  watching: Watching,
  within: Within,
  { cursor, ...filters }: Record<string, unknown>,
  log: Log,
) {
  const [person] = watching
  const limit = await childLimit(engine, watching)
  const asked = queryOf(within, filters)
  const search = limit ? searchWithin(asked, limit) : asked
  const after =
    typeof cursor === 'string' && cursor ? cursor.slice(0, 2000) : undefined
  const [page, listed] = await Promise.all([
    after === undefined && within.kind !== 'similar'
      ? facetHeader(engine, within, person, limit, log)
      : undefined,
    galleryPage(engine, person, search, { cursor: after, within, app: true }),
  ])
  if (page === 'unknown') return NOWHERE
  if (page === null || !listed) return null
  const { options, total, ...titles } = listed
  return {
    ...titles,
    ...(page && { page }),
    // A streaming service is asked title by title.
    total: search.servico || search['sem-servico'] ? null : total,
    groups: [],
    ...(options &&
      (within.kind === 'similar'
        ? {
            groups: similarGroups(discoveryGroups(options, [])),
            chrome: similarChrome(search, options),
          }
        : {
            groups: facetGroups(options, page ?? within),
            chrome: facetChrome(search, options),
          })),
  }
}
