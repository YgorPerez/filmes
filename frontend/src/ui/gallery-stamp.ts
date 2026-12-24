import type { InfiniteData, Query, QueryClient } from '@tanstack/react-query'
import type { SeenMark } from '@filmes/finder/title-card'
import { readPosterMark } from '#/content/poster-mark'
import type { GalleryPage, PosterMark } from '#/platform/people'

// What a poster of the Galeria says after an act on its film, written in the
// pages the client holds: none of them is read again.

type GalleryPages = InfiniteData<GalleryPage | null, string | undefined>

/** A query of `galleryQuery`: `['galeria', search]`, the search an object
 * (the rating mode's and the Indicar's keys go on with a word). */
const isGallery = (query: Query) =>
  query.queryKey.length === 2 &&
  typeof query.queryKey[1] === 'object' &&
  query.queryKey[1] !== null

/** Whether a Galeria the client holds has film `id` on a page. */
const holds = (client: QueryClient, id: string) =>
  client
    .getQueriesData<GalleryPages>({
      queryKey: ['galeria'],
      predicate: isGallery,
    })
    .some(([, data]) =>
      data?.pages.some((page) => page?.films.some((film) => film.id === id)),
    )

/** The pages with film `id`'s poster saying `mark`; the rest as it was. */
function stamped(data: GalleryPages, id: string, mark: PosterMark) {
  return {
    ...data,
    pages: data.pages.map((page) =>
      page?.films.some((film) => film.id === id)
        ? {
            ...page,
            films: page.films.map((film) =>
              film.id === id ? { ...film, ...mark } : film,
            ),
          }
        : page,
    ),
  }
}

/** After an action on film `id` in its sheet or on its page (#1695): every
 * Galeria the client holds with the film says what its poster says now,
 * read for that film alone. No page is read again, so the grid keeps its
 * place, and a film that left the filters ("Não vi", and she saw it)
 * stays on it until the next read. Nothing is read when no Galeria holds
 * the film. */
export async function stampPoster(client: QueryClient, id: string) {
  if (!holds(client, id)) return
  const mark = await readPosterMark({ data: id }).catch(() => null)
  if (mark === null) return
  client.setQueriesData<GalleryPages>(
    { queryKey: ['galeria'], predicate: isGallery },
    (data) => (data === undefined ? data : stamped(data, id, mark)),
  )
}

/** After Pronto over Explorar's grid (#3174): the posters say what it wrote,
 * and no page is read again. */
export function stampSeen(
  client: QueryClient,
  marks: Readonly<Record<string, SeenMark>>,
) {
  client.setQueriesData<GalleryPages>(
    { queryKey: ['galeria'], predicate: isGallery },
    (data) =>
      Object.entries(marks).reduce(
        (now, [id, seen]) => now && stamped(now, id, { seen }),
        data,
      ),
  )
}
