import { facetPage, type Engine, type FacetPage } from '@filmes/engine'
import {
  facetChrome,
  facetGroups,
  facetQuery,
} from '@filmes/finder/facet-chrome'
import type { Facet } from '@filmes/finder/facet-page'
import { childLimit } from './child-search'
import { searchWithin } from './child-profile'
import { logEngineError } from './engine-log'
import { galleryPage, type TagsOf } from './people'

// The page of a studio, a country or an original language for the phone app (#3818), from the reads of the site's
// (#3817): `explorar` with `within`. Only what the profile's age allows is listed, counted or offered (#1957).

/** The page's header; null when the Catálogo does not have it. */
async function header(
  engine: Engine,
  person: string,
  facet: Facet,
  maxAgeRating: Awaited<ReturnType<typeof childLimit>>,
): Promise<{ page: FacetPage | null } | null> {
  const read = await engine.run(
    facetPage({
      ...facet,
      viewer: person,
      ...(maxAgeRating && { maxAgeRating }),
    }),
    { owner: person },
  )
  if (read.exitCode === 0) return { page: read.output }
  if (read.output.error.code === 'unknown_target') return { page: null }
  logEngineError(read)
  return null
}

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

/** The page, or what follows its `cursor`; null when the engine cannot run. */
export async function facetDiscovery(
  engine: Engine,
  person: string,
  within: Facet,
  { cursor, ...filters }: Record<string, unknown>,
) {
  const limit = await childLimit(engine, [person])
  const asked = facetQuery(filters)
  const search = limit ? searchWithin(asked, limit) : asked
  const after =
    typeof cursor === 'string' && cursor ? cursor.slice(0, 2000) : undefined
  const [head, listed] = await Promise.all([
    after === undefined ? header(engine, person, within, limit) : undefined,
    galleryPage(engine, person, search, { cursor: after, within }),
  ])
  if (head?.page === null) return NOWHERE
  if (head === null || !listed) return null
  const { options, total, ...titles } = listed
  return {
    ...titles,
    ...head,
    // A streaming service is asked title by title.
    total: search.servico || search['sem-servico'] ? null : total,
    groups: options ? facetGroups(options, head?.page ?? within) : [],
    ...(options && { chrome: facetChrome(search, options) }),
  }
}
