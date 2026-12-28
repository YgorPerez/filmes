import { groupLimit, type Engine } from '@filmes/engine'
import type { GallerySearch } from '@filmes/finder/filter-query'
import { searchWithin } from './child-profile'

/** The strictest age rating the children among `people` allow (#1957), or
 * null with no child; L when the ages could not be read. */
export async function childLimit(engine: Engine, people: readonly string[]) {
  const limit = await engine.run(groupLimit(people))
  if (limit.exitCode !== 0) return 'L' as const
  return limit.output && limit.output.maxRating
}

/** `search` with "Classificação até" no higher than the youngest child's
 * among `people` allows. */
export async function childSearch(
  engine: Engine,
  people: readonly string[],
  search: GallerySearch,
) {
  const maxRating = await childLimit(engine, people)
  return maxRating ? searchWithin(search, maxRating) : search
}
