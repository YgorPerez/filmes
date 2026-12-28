import { createServerFn } from '@tanstack/react-start'
import { pathSlug, profileMiddleware } from './owner'

/** The names a title has in other countries (#3815), read when its section
 * comes near the screen: for whoever may open its page, logged in or not. A read that failed
 * throws, so the section says so and asks again. */
export const readOtherTitles = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator(pathSlug)
  .handler(async ({ data }) => {
    const { appOtherTitles } = await import('#/platform/title-card')
    const titles = await appOtherTitles(data)
    if (titles === null) throw new Error('titles not read')
    return titles
  })
