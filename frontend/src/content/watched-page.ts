import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, pathSlug } from './owner'

// The read of `/u/<handle>/viu/<film>` (#1682, map #1676). Shared by the page
// and the server, so nothing here imports the engine outside a handler.

const FILM = /^tt\d+$/

/** Her mark of the film as the logged-in Pessoa (or nobody) sees it;
 * `'unknown'` for the 404, null when the engine cannot run. */
export const readWatchedPage = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((data: unknown) => {
    const { handle, film } = (data ?? {}) as {
      handle?: unknown
      film?: unknown
    }
    return {
      handle: pathSlug(handle),
      film: typeof film === 'string' && FILM.test(film) ? film : null,
    }
  })
  .handler(async ({ context, data }) => {
    // No film has an id like that.
    if (data.film === null) return 'unknown' as const
    const { appWatchedPage } = await import('#/platform/watched-page')
    return appWatchedPage(data.handle, data.film, context.owner?.person ?? null)
  })
