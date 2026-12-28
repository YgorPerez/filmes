import { createServerFn } from '@tanstack/react-start'
import { pathSlug, profileMiddleware } from './owner'

/** When a film opens in every country (#3812), read when its section
 * comes near the screen:
 * for anyone, logged in or not. A read that failed throws, so the section
 * says so and asks again. */
export const readFilmReleases = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator(pathSlug)
  .handler(async ({ data }) => {
    const { appFilmReleases } = await import('#/platform/title-card')
    const releases = await appFilmReleases(data)
    if (releases === null) throw new Error('releases not read')
    return releases
  })
