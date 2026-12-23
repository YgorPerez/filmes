// The Termos de uso (#2533, map #2531) and the privacy policy (#2532): their
// addresses, and the versions in force from the engine (`@filmes/engine/terms`),
// the one source the pages print and the sign-up step (#2534) records, and
// the Termos de reprodução (#2611) a play asks before its first source.

export { PLAYBACK_TERMS, PRIVACY_POLICY, TERMS } from '@filmes/engine/terms'

/** The page's address, open to anyone. */
export const TERMS_PATH = '/termos'

/** The privacy policy's address (#2532). */
export const PRIVACY_PATH = '/privacidade'

/** Where data requests and takedown notices go. */
export const PRIVACY_EMAIL = 'privacidade@temestudo.cloud'

/** `/entrar` runs no script on a direct visit: its "Relatar problema" (#2928)
 * goes to the credits' page with this, which opens the sheet. */
export const REPORT_SPOT = '#relatar'
