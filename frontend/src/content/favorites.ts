import type { FavoriteAsk } from '@filmes/finder/favorites'
import { createServerFn } from '@tanstack/react-start'
import { profileMiddleware, pathSlug, requireOwner } from './owner'

/** A page of what a Pessoa may pick as a Favorito (#3197). A request with no
 * Dono is refused, and the engine refuses a Pessoa she cannot see. */
export const readFavoriteTitles = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator((value: unknown) => {
    const { person, query, after } = (value ?? {}) as Record<string, unknown>
    return { person: pathSlug(person), query, after } as {
      person: string
    } & FavoriteAsk
  })
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appFavoriteTitles } = await import('#/platform/people')
    return appFavoriteTitles(data, context.owner.person)
  })
