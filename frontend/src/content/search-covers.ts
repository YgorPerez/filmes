import { createServerFn } from '@tanstack/react-start'
import { profileMiddleware, requireOwner } from './owner'

// The posters of a Catálogo search's results (#924): the result row asks for them once the films are on screen, so
// the search itself never waits on TMDB.

/** How many films one call asks for: a search's list shows fewer. */
const MAX_FILMS = 12

/** The ids of `value` that are IMDb film ids, each once, at most `max`. */
export const coverIds = (value: unknown, max: number): readonly string[] =>
  Array.isArray(value)
    ? [
        ...new Set(
          value.filter(
            (id): id is string => typeof id === 'string' && /^tt\d+$/.test(id),
          ),
        ),
      ].slice(0, max)
    : []

/** The posters of some films, for a logged-in Dono. */
export const readSearchCovers = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator((value: unknown) => coverIds(value, MAX_FILMS))
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    if (data.length === 0) return {}
    const { appSearchCovers } = await import('#/platform/title-card')
    return appSearchCovers(data)
  })
