import { createServerFn } from '@tanstack/react-start'
import { pathSlug, profileMiddleware } from './owner'

/** When a film opens out of Brazil (#3812), read when the section opens:
 * for anyone, logged in or not. A read that failed throws, so the section
 * says so and asks again. */
export const readForeignReleases = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator(pathSlug)
  .handler(async ({ data }) => {
    const { appForeignReleases } = await import('#/platform/film-releases')
    const releases = await appForeignReleases(data)
    if (releases === null) throw new Error('releases not read')
    return releases
  })
