import type { Engine } from '@filmes/engine'
import {
  facetChrome,
  facetGroups,
  facetQuery,
} from '@filmes/finder/facet-chrome'
import type { Facet } from '@filmes/finder/facet-page'
import { childLimit } from './child-search'
import { searchWithin } from './child-profile'
import { facetHeader } from './facet-header'
import { galleryPage, type TagsOf } from './people'
import type { Log } from './title-page'

// The page of a studio, a country or an original language for the phone app (#3818), from the reads of the site's
// (#3817): `explorar` with `within`. Only what the profile's age allows is listed, counted or offered (#1957).

/** What the page's tags are read under. */
export async function facetTags(
  engine: Engine,
  person: string,
  within: Facet,
  filters: Record<string, unknown>,
): Promise<TagsOf> {
  const limit = await childLimit(engine, [person])
  const search = facetQuery(filters)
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
  person: string,
  within: Facet,
  { cursor, ...filters }: Record<string, unknown>,
  log: Log,
) {
  const limit = await childLimit(engine, [person])
  const asked = facetQuery(filters)
  const search = limit ? searchWithin(asked, limit) : asked
  const after =
    typeof cursor === 'string' && cursor ? cursor.slice(0, 2000) : undefined
  const [page, listed] = await Promise.all([
    after === undefined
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
    groups: options ? facetGroups(options, page ?? within) : [],
    ...(options && { chrome: facetChrome(search, options) }),
  }
}
