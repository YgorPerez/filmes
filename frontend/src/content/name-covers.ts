import { createServerFn } from '@tanstack/react-start'
import { coverIds } from './film-page'
import { pathSlug } from './owner'

// The posters of a name's titles, which its grid asks for as it nears them (#3179). Apart from `film-page.ts`, which every
// page loads: only the name page's own chunk brings this.

/** How many of a name's posters one call asks for. */
const MAX_NAME_POSTERS = 40

const readNamePosters = createServerFn({ method: 'GET' })
  .validator((data: unknown) => {
    const { id, films } = (data ?? {}) as { id?: unknown; films?: unknown }
    return { id: pathSlug(id), films: coverIds(films, MAX_NAME_POSTERS) }
  })
  .handler(async ({ data }) => {
    const { appNameCovers } = await import('#/platform/film-page')
    return appNameCovers(data.id, data.films)
  })

/** The posters of titles of the name `id`, for whoever looks (#3179). */
export async function loadNameCovers(id: string, films: readonly string[]) {
  const parts = Array.from(
    { length: Math.ceil(films.length / MAX_NAME_POSTERS) },
    (_, i) => films.slice(i * MAX_NAME_POSTERS, (i + 1) * MAX_NAME_POSTERS),
  )
  const read = await Promise.all(
    parts.map((part) => readNamePosters({ data: { id, films: part } })),
  )
  return Object.assign({}, ...read) as Record<string, string | null>
}
