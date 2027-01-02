// The links of `kept-links.ts` forgotten, apart from it: every page of the site
// loads this, and only the player the rest.

import { forgetSiteStarts, type PendingStore } from './pending-starts.ts'
import { forgetCodes } from './playback-code.ts'
export const LINKS_KEY = 'finder:links'
/** The files of `set-aside-files.ts`. */
export const SET_ASIDE_KEY = 'finder:set-aside'
/** The subtitles of `undone-subtitles.ts`. */
export const UNDONE_KEY = 'finder:undone-subtitles'
/** The speeds of `network-speed.ts`. */
export const NETWORK_SPEED_KEY = 'finder:network-speed'

export function forgetLinks(storage: Pick<Storage, 'removeItem'> | undefined) {
  try {
    storage?.removeItem(LINKS_KEY)
  } catch {
    /* A browser that refuses its storage kept none. */
  }
}

/** Signing out, or leaving the Casa: also the files known to lack a language,
 * which are the browser's and stay when only the profile changes (#4891), the
 * subtitles undone (#5828), what its network brought (#5448), and the code and
 * the starts of her plays (#6262). */
export async function forgetFiles(storage: PendingStore | undefined) {
  forgetLinks(storage)
  try {
    storage?.removeItem(SET_ASIDE_KEY)
    storage?.removeItem(UNDONE_KEY)
    storage?.removeItem(NETWORK_SPEED_KEY)
  } catch {
    /* A browser that refuses its storage kept none. */
  }
  if (storage)
    await Promise.all([forgetSiteStarts(storage), forgetCodes(storage)])
}
