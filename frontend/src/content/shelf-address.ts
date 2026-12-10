// A shelf's own page (#1479), `/prateleiras/<slug>`, and the sizes of the
// pages the row and the page read. Client-safe: the stories' pieces read
// it.

/** The shelf's own page: every film it keeps, in her taste order. */
export const shelfPath = (slug: string) =>
  `/prateleiras/${encodeURIComponent(slug)}`

/** The films the home's row grows to before it ends in "Ver todos". */
export const ROW_MAX = 48

/** A page of a row as it scrolls, and of the shelf's own page. */
export const ROW_PAGE = 12
export const GRID_PAGE = 24
