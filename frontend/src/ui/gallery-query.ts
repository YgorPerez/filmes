import {
  queryOptions,
  type InfiniteData,
  type Query,
  type QueryClient,
} from '@tanstack/react-query'
import {
  readGallery,
  readNominationSessions,
  readPosterMark,
  readRatingMode,
} from '#/content/gallery'
import type { RatingModeSearch } from '#/content/gallery-rating'
import type { GallerySearch } from '#/content/gallery-search'
import type { GalleryPage, GalleryView, PosterMark } from '#/platform/gallery'
import type { RatingModeView } from '#/platform/gallery-rating'
import { cursorListQuery } from './kit/infinite-list'

// The Galeria's pages as TanStack Query holds them (#894): one infinite
// query per address, which the route's loader fills and the screen grows
// as the grid scrolls. Client-safe.

/** How often a Galeria whose Notas previstas are being computed (#1703)
 * reads again: from the first page, so the pages it shows next are the
 * ranked ones. */
const COMPUTING_REFETCH_MS = 5000

/** The Galeria of `search`, a page at a time. */
export const galleryQuery = (search: GallerySearch) => ({
  ...cursorListQuery(
    ['galeria', search],
    (cursor) => readGallery({ data: { search, cursor } }),
    (page: GalleryPage) => page.next,
  ),
  refetchInterval: (query: {
    state: { data?: { pages: ReadonlyArray<GalleryPage | null> } }
  }) =>
    query.state.data?.pages[0]?.computing === true
      ? COMPUTING_REFETCH_MS
      : false,
})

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

/** The open Sessions she may nominate a film to (#506), read after the
 * grid is on the screen (#1041): only the poster's menu with the
 * JavaScript offers them, so the page never waits for them. */
export const nominationSessionsQuery = () =>
  queryOptions({
    queryKey: ['galeria', 'indicar'],
    queryFn: () => readNominationSessions(),
    staleTime: 60_000,
  })

/** The rating mode of `search` (#569), a page at a time: each page says
 * whose taste again, and holds a page of the Galeria. */
export const ratingModeQuery = (search: RatingModeSearch) =>
  cursorListQuery(
    ['galeria', 'avaliar', search],
    (cursor) => readRatingMode({ data: { search, cursor } }),
    (view: RatingModeView) =>
      view.kind === 'page' ? (view.gallery?.next ?? null) : null,
  )

/** The Galeria the pages hold, or null when the first could not be read:
 * the films in order, how far the streaming filter looked (the last
 * page's) and the pages' warnings, each once. */
export function galleryViewOf(
  pages: ReadonlyArray<GalleryPage | null>,
): GalleryView | null {
  const first = pages[0]
  if (first?.options === undefined) return null
  const read = pages.filter((page) => page !== null)
  const last = read.at(-1)
  const warnings = [...new Set(read.flatMap((page) => page.warnings ?? []))]
  return {
    films: read.flatMap((page) => page.films),
    total: first.total,
    more: last?.next != null,
    ...(last?.streaming !== undefined && { streaming: last.streaming }),
    ...(warnings.length > 0 && { warnings }),
    options: first.options,
    ...(first.people !== undefined && { people: first.people }),
    ...(first.computing === true && { computing: true }),
  }
}
