import { createServerFn } from '@tanstack/react-start'
import { profileMiddleware, pathSlug, requireOwner } from './owner'

/** What film `id`'s poster says now for the logged-in Dono (#1695): her
 * Já visto and the list it is on, after an action in its sheet or page. */
export const readPosterMark = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator(pathSlug)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appPosterMark } = await import('#/platform/people')
    return appPosterMark(context.owner.person, data)
  })
