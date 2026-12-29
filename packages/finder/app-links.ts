// Verified App Links (#2756, map #2752): the app declares the site's paths
// with autoVerify (app.config.ts), and the site answers Android at
// /.well-known/assetlinks.json with this package and certificate
// (frontend/src/platform/app-links.ts).

/** The same app link eligibility in the page's first paint and on tap. */
export const APP_ANDROID = /Android/i
export const TELEVISION =
  /\b(?:TV|AFT\w*|Silk)\b|SmartTV|GoogleTV|AndroidTV|FireTV/i

/** The release APK's package. */
export const APP_PACKAGE = 'cloud.temestudo.finder'

/** The host Android verifies. Only this one: the verifier follows no
 * redirect, and cinema.temestudo.cloud answers every path with a 301. */
export const LINK_HOST = 'finder.temestudo.cloud'

/** The SHA-256 of the release key's certificate, which never changes (the
 * README: never replace the key). Public: `apksigner verify --print-certs`
 * on /android/estavel/Finder.apk gives it. */
export const RELEASE_CERTIFICATES = [
  '7B:FA:D1:18:2B:70:DE:DB:9A:68:4B:F8:95:36:7A:81:82:ED:AD:F7:2C:A2:E5:01:A9:33:2D:D7:35:FB:2B:03',
]

/** Where the site sends her back to the app after "Continuar com a minha
 * Conta" (#3198), with the one-use code in the query. Only once Android has
 * verified the link is it sure that this APK alone gets it: before that, or
 * where the check failed, the browser or another app may open it. The code
 * is then no use without the proof key, which never leaves the app that
 * asked. The browser moves on to an address without the code.
 * `PersonalAccount.kt` has the same path. */
export const SIGN_IN_RETURN = '/oauth/app'

/** Opens Finder on a TV from the phone (#4924), with a one-use code after the
 * `#`. On a TV without the app the site answers it with the guide.
 * `TvCallActivity.kt` and the module's manifest have the same path. */
export const TV_CALL_PATH = '/abrir-na-tv'

/** The page a Link da Casa opens (#3205), in the app too (#3206). The token
 * goes after the `#`, which no browser sends to a server.
 * `HouseholdLink.kt` has the same path. */
export const HOUSEHOLD_LINK_PATH = '/entrar-na-casa'
