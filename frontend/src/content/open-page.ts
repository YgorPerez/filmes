// An open page for visitors (#2061, map #2059): a page out of the Dono gate that a visitor reads with no login, the
// Catálogo's part alone, and a Dono as before. Its route says so in its `headers` (`openPageHeaders`), and the server's
// entry turns the mark into the cache's header (`platform/open-page.ts`). Client-safe.

/** How long, in seconds, a visitor's open page is kept, on the server and
 * by the browser. */
export const OPEN_PAGE_MAX_AGE = 600

/** The mark of an open page a visitor got: the server's entry takes it
 * off and lets the page be kept (`openPageResponse`). */
export const OPEN_PAGE_HEADER = 'X-Finder-Open-Page'

/** An open page's `headers`: the mark when nobody is logged in; a Dono's
 * page keeps `private, no-store`. */
export const openPageHeaders = (owner: unknown): Record<string, string> =>
  owner ? {} : { [OPEN_PAGE_HEADER]: 'visitor' }
