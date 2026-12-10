import { GRID_PAGE } from '#/content/shelf-address'
import { readShelfPage } from '#/content/shelves'
import type { ShelfPageView } from '#/platform/shelves'
import { cursorListQuery } from './kit/infinite-list'

// A shelf's own page (#1479) as TanStack Query holds it: one infinite
// query over the engine's cursor, 24 films a page, which the route's
// loader fills and the grid grows as it scrolls, as the Galeria's (#894).
// Client-safe.

/** The pages of her shelf `slug`; 'unknown' for one she has none of. */
export const shelfQuery = (slug: string) =>
  cursorListQuery<ShelfPageView | 'unknown'>(
    ['prateleira', slug],
    (cursor) =>
      readShelfPage({
        data: {
          slug,
          cursor: cursor === undefined ? 0 : Number(cursor),
          size: GRID_PAGE,
        },
      }),
    (page) =>
      page === 'unknown' || page.next === null ? null : String(page.next),
  )
