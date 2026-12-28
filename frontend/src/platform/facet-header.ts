import { facetPage, type Engine, type FacetPage } from '@filmes/engine'
import type { childRating } from './child-profile'
import type { Log } from './title-page'
import type { Facet } from '@filmes/finder/facet-page'

/** The header of the page of a studio, a country or a language, for the site
 * (#3817) and the phone app (#3818): `viewer`'s, within the limit of a child;
 * `unknown` when the Catálogo does not have it, null when the engine failed
 * (logged). */
export async function facetHeader(
  engine: Engine,
  { kind, id }: Facet,
  viewer: string | undefined,
  maxAgeRating: Awaited<ReturnType<typeof childRating>>,
  log: Log,
): Promise<FacetPage | 'unknown' | null> {
  const outcome = await engine.run(
    facetPage({
      kind,
      id,
      ...(viewer !== undefined && { viewer }),
      ...(maxAgeRating && { maxAgeRating }),
    }),
    viewer === undefined ? {} : { owner: viewer },
  )
  if (outcome.exitCode === 0) return outcome.output
  if (outcome.output.error.code === 'unknown_target') return 'unknown'
  log(outcome)
  return null
}
