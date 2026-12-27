import type { Within } from '@filmes/finder/similar-list'
import { readGallery, readRatingMode } from '#/content/gallery'
import type { GallerySearch, RatingModeSearch } from '#/content/gallery-search'
import type {
  GalleryPage,
  GalleryView,
  RatingModeView,
} from '#/platform/people'
import { cursorListQuery } from './cursor-list'

// The Galeria's pages as TanStack Query holds them (#894): one infinite query per address, which the route's loader
// fills and the screen grows as the grid scrolls. Client-safe.

/** How often a Galeria whose Notas previstas are being computed (#1703)
 * reads again: from the first page, so the pages it shows next are the
 * ranked ones. */
const COMPUTING_REFETCH_MS = 5000

/** The Galeria of `search`, a page at a time. */
export const galleryQuery = (
  search: GallerySearch,
  person?: string,
  /** The page of a studio, a country or a language it is on (#3817). */
  within?: Within,
) => ({
  ...cursorListQuery(
    ['galeria', { search, person, within }],
    (cursor) => readGallery({ data: { search, cursor, within } }),
    (page: GalleryPage) => page.next,
  ),
  refetchInterval: (query: {
    state: { data?: { pages: ReadonlyArray<GalleryPage | null> } }
  }) =>
    query.state.data?.pages[0]?.computing === true
      ? COMPUTING_REFETCH_MS
      : false,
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
