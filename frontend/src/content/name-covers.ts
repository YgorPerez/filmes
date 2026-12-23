import { MAX_NAME_POSTERS, readNamePosters } from './film-page'

/** The posters of titles of the name `id`, as its grid nears
 * them (#3179): in calls of at most `MAX_NAME_POSTERS`. */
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
