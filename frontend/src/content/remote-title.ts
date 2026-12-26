import type { RemoteTitle } from '@filmes/finder/remote-control'
import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, pathSlug } from './owner'

/** What the TV's remote shows of the title that plays (#3764), as who is
 * logged in sees its page; none out of the Catálogo. */
export const readRemoteTitle = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(pathSlug)
  .handler(async ({ context, data }): Promise<RemoteTitle | undefined> => {
    const { appFilmPage } = await import('#/platform/film-page')
    const page = await appFilmPage(data, context.owner)
    if (page === null || page === 'unknown') return
    return {
      title: page.title,
      picture: page.details?.backdrop,
      episodes: page.seasons?.flatMap(({ episodes }) =>
        episodes.map(({ episode, title }) => ({ episode, title })),
      ),
    }
  })
