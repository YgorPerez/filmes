// The links of `kept-links.ts` forgotten, apart from it: every page of the site
// loads this, and only the player the rest.

export const LINKS_KEY = 'finder:links'
/** The files of `lacking-files.ts`. */
export const LACKING_KEY = 'finder:lacking'

export function forgetLinks(storage: Pick<Storage, 'removeItem'> | undefined) {
  try {
    storage?.removeItem(LINKS_KEY)
  } catch {
    /* A browser that refuses its storage kept none. */
  }
}

/** Signing out, or leaving the Casa: also the files known to lack a language,
 * which are the browser's and stay when only the profile changes (#4891). */
export function forgetFiles(storage: Pick<Storage, 'removeItem'> | undefined) {
  forgetLinks(storage)
  try {
    storage?.removeItem(LACKING_KEY)
  } catch {
    /* A browser that refuses its storage kept none. */
  }
}
