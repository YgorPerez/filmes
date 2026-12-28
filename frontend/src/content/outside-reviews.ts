import { createServerFn } from '@tanstack/react-start'
import { pathSlug, profileMiddleware } from './owner'

/** The reviews from Trakt on a title's page (#3833), read when their
 * section comes near the screen, for whoever reads the page, logged in or not; none in a child's
 * profile, null when they did not come. */
export const readOutsideReviews = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator((id: unknown) => pathSlug(id))
  .handler(async ({ context, data }) => {
    const { appOutsideReviews } = await import('#/platform/lists')
    return appOutsideReviews(data, context.owner?.person ?? null)
  })
