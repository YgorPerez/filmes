import { outsideReviews, type Engine } from '@filmes/engine'
import { excerpt } from '@filmes/finder/excerpt'
import {
  withoutSpoilers,
  type OutsideReviewView,
} from '@filmes/finder/outside-reviews'
import type { Allowed, Log } from './title-page'

// The reviews from Trakt on a title's page (#3833), read when she opens the section, on the site and in the app. Apart
// from the page, which never waits for them. Server only.

/** The first reviews of title `id` on Trakt as `viewer` may see them;
 * `unknown` out of the Catálogo or over her limit (`allowed`), null when
 * Trakt or the engine did not answer. */
export async function outsideReviewViews(
  engine: Engine,
  id: string,
  viewer: string | null,
  { log, allowed }: { log: Log; allowed?: Allowed },
): Promise<OutsideReviewView[] | 'unknown' | null> {
  // Her grant first, as the page's own read does.
  if (allowed && !(await allowed([id])).includes(id)) return 'unknown'
  const found = await engine.run(
    outsideReviews({ film: id, viewer }),
    viewer === null ? {} : { owner: viewer },
  )
  if (found.exitCode !== 0) {
    if (found.output.error.code === 'unknown_target') return 'unknown'
    log(found)
    return null
  }
  return (
    found.output?.map((review) => {
      const text = withoutSpoilers(review.blocks)
        .map(({ runs }) => runs.map((run) => run.text).join(''))
        .join('\n\n')
      const start = excerpt(text)
      return { ...review, start: start === text ? null : start }
    }) ?? null
  )
}
