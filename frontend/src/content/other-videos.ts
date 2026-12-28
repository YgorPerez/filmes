import { createServerFn } from '@tanstack/react-start'
import { pathSlug, profileMiddleware } from './owner'

/** The videos of a title besides its trailer (#3838), read when its section
 * comes near the screen: for whoever may open its page, logged in or not. A read that failed
 * throws, so the section says so and asks again. */
export const readOtherVideos = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator(pathSlug)
  .handler(async ({ data }) => {
    const { appOtherVideos } = await import('#/platform/title-card')
    const videos = await appOtherVideos(data)
    if (videos === null) throw new Error('videos not read')
    return videos
  })
