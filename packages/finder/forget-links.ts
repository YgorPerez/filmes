// The links of `kept-links.ts` forgotten, apart from it: every page of the site
// loads this, and only the player the rest.

export const LINKS_KEY = 'finder:links'

export function forgetLinks(storage: Pick<Storage, 'removeItem'> | undefined) {
  try {
    storage?.removeItem(LINKS_KEY)
  } catch {
    /* A browser that refuses its storage kept none. */
  }
}
