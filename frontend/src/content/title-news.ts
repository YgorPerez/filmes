import { createServerFn } from '@tanstack/react-start'
import {
  getRequestHeader,
  setResponseHeader,
} from '@tanstack/react-start/server'
import { pathSlug, profileMiddleware } from './owner'

// The Notícias of a film's page (#3850), read when the section comes near the screen. Shared by the page and the server, so nothing
// here imports the engine outside a handler.

/** The headlines about a film, for whoever reads its page, logged in or not;
 * null when the engine failed. */
export const readTitleNews = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator((data: unknown) => pathSlug(data))
  .handler(async ({ context, data }) => {
    // The Guardian's terms: no cache may keep it for a day.
    setResponseHeader('Cache-Control', 'private, no-store')
    const { appTitleNews } = await import('#/platform/lists')
    return appTitleNews(
      data,
      context.owner?.person ?? null,
      getRequestHeader('user-agent') ?? '',
    )
  })
