import { createServerFn } from '@tanstack/react-start'
import { pathSlug, profileMiddleware } from './owner'

/** Everyone who worked on a title (#3814), read when "Ver toda a equipe"
 * opens: for anyone, logged in or not. A read that failed throws, so the
 * list says so and asks again. */
export const readFullCrew = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator(pathSlug)
  .handler(async ({ data }) => {
    const { appFullCrew } = await import('#/platform/title-card')
    const crew = await appFullCrew(data)
    if (crew === null) throw new Error('crew not read')
    return crew
  })
