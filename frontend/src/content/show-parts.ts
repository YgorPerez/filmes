import { createServerFn } from '@tanstack/react-start'
import { pathSlug, profileMiddleware } from './owner'

/** The parts of a show (#4189), read once its page is there: the map may ask
 * TMDB. None for a visitor. A read that failed throws; the server has why in
 * its log. */
export const readShowParts = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator(pathSlug)
  .handler(async ({ data, context }) => {
    const { appShowParts } = await import('#/platform/film-page')
    const read = await appShowParts(context.owner, data)
    if (read === null) throw new Error('parts not read')
    return read
  })
