// The Termos de uso (#2533, map #2531): the version in force and the day it
// took effect, in one place. The page (`ui/terms.tsx`) prints them, and the
// sign-up's acceptance (#2534) records `TERMS.version`. A text that changes
// gets a new version and date here, in the same PR.

/** The page's address, open to anyone. */
export const TERMS_PATH = '/termos'

/** The privacy policy's address (#2532). */
export const PRIVACY_PATH = '/privacidade'

/** Where data requests and takedown notices go. */
export const PRIVACY_EMAIL = 'privacidade@temestudo.cloud'

/** The version in force: a number that only goes up, and the day it took
 * effect (`YYYY-MM-DD`). */
export const TERMS = { version: 1, effective: '2026-12-21' } as const

/** The privacy policy's (#2532, `ui/privacy-policy.tsx`), the same way: a change to what is kept, for how long or
 * with whom is a new version. */
export const PRIVACY_POLICY = { version: 1, effective: '2026-12-21' } as const
