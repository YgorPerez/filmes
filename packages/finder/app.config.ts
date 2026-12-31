// The Finder app for phone and TV (#2754): `expo prebuild` writes android/
// from this, the plugins in plugins/ and the local modules in modules/.
import type { ExpoConfig } from 'expo/config'
import { existsSync } from 'node:fs'
import { HOUSEHOLD_LINK_PATH, LINK_HOST, SIGN_IN_RETURN } from './app-links.ts'
import version from './app-version.json' with { type: 'json' }

const link = (host: string, path?: string) => ({
  action: 'VIEW',
  category: ['DEFAULT', 'BROWSABLE'],
  data: [{ scheme: 'finder', host, ...(path && { pathPrefix: path }) }],
})

/** The site paths the router opens from a `finder://` link (routes.ts). */
const ROUTED = [
  'filme',
  'serie',
  'nome',
  'estudio',
  'pais',
  'idioma',
  'explorar',
  'buscar',
  'sessoes',
  'voce',
  'amigos',
  'downloads',
  'para-ver',
]
/** The site's pages that open in the app (#2756): the routes of ROUTED the
 * site has too and two of its QRs, on verified https links. Plain `path` and `pathPrefix`: an
 * older Android ignores `pathAdvancedPattern` and would then take the whole
 * site, /entrar included. */
const SITE_PATHS = [
  { pathPrefix: '/filme/' },
  { pathPrefix: '/serie/' },
  { pathPrefix: '/nome/' },
  { pathPrefix: '/estudio/' },
  { pathPrefix: '/pais/' },
  { pathPrefix: '/idioma/' },
  { path: '/sessoes' },
  { pathPrefix: '/sessoes/' },
  { path: '/explorar' },
  { path: '/buscar' },
  { path: '/voce' },
  { path: '/amigos' },
  { path: '/para-ver' },
  // The browser brings her back signed in (#3198).
  { path: SIGN_IN_RETURN },
  // The QRs the app opens itself (#3038): Conectar celular and the Link da
  // Sessão. The TV sign-in and the approvals are confirmed on the site.
  { path: '/controle' },
  { path: '/participar' },
  // The Link da Casa (#3206), its key after the `#`.
  { path: HOUSEHOLD_LINK_PATH },
]

/** The certificate of the key the site signs updates with (#2757), which
 * `frontend/scripts/updates-wizard.sh` writes; the key never comes here. */
export const UPDATES_CERTIFICATE = './certs/updates.pem'

/** Updates over the air from the site (#2757, map #2752), only signed ones:
 * without the certificate the app takes no update at all, never an unsigned
 * one. `FINDER_UPDATES_URL` points a local build at another server. The lab app
 * takes none either (#5892): it measures the JavaScript it was built with. */
export function updatesFor(certificate: boolean): ExpoConfig['updates'] {
  if (!certificate || process.env.EXPO_PUBLIC_FINDER_LAB)
    return { enabled: false }
  return {
    enabled: true,
    url:
      process.env.FINDER_UPDATES_URL ??
      'https://finder.temestudo.cloud/app/atualizacao',
    checkAutomatically: 'ON_LOAD',
    fallbackToCacheTimeout: 0,
    codeSigningCertificate: UPDATES_CERTIFICATE,
    codeSigningMetadata: { keyid: 'main', alg: 'rsa-v1_5-sha256' },
  }
}

const config: ExpoConfig = {
  name: 'Finder',
  slug: 'finder',
  version: version.name,
  platforms: ['android'],
  experiments: { reactCompiler: true },
  // A native change makes another runtime version: the update CI publishes
  // reaches only the APKs built from the same native code.
  runtimeVersion: { policy: 'fingerprint' },
  updates: updatesFor(
    existsSync(new URL(UPDATES_CERTIFICATE, import.meta.url)),
  ),
  android: {
    package: 'cloud.temestudo.finder',
    versionCode: version.code,
    // The rest come from modules/finder-device's manifest.
    permissions: [],
    blockedPermissions: [
      'android.permission.READ_EXTERNAL_STORAGE',
      'android.permission.WRITE_EXTERNAL_STORAGE',
      'android.permission.SYSTEM_ALERT_WINDOW',
      'android.permission.VIBRATE',
    ],
    intentFilters: [
      link('play', '/'),
      {
        ...link('participar'),
        data: [
          { scheme: 'finder', host: 'participar' },
          { scheme: 'finder', host: 'como-foi' },
        ],
      },
      // The browser hands the phone back after pairing (#2099).
      link('conectado'),
      // The site's page under the QR of Conectar celular (#3035).
      link('controle'),
      // The same button on the page of the Link da Casa (#3206).
      link('entrar-na-casa'),
      // The site's pages, on their routes (#2755): finder://filme/tt…
      {
        ...link('filme'),
        data: ROUTED.map((host) => ({ scheme: 'finder', host })),
      },
      // The same pages from the site, without asking which app: Android checks
      // the site's /.well-known/assetlinks.json names this APK (#2756).
      {
        action: 'VIEW',
        autoVerify: true,
        category: ['DEFAULT', 'BROWSABLE'],
        data: SITE_PATHS.map((path) => ({
          scheme: 'https',
          host: LINK_HOST,
          ...path,
        })),
      },
    ],
  },
  plugins: [
    // One APK for phone and TV: the leanback launcher, no touchscreen required.
    ['@react-native-tvos/config-tv', { isTV: true }],
    // The routes of app/ (#2755).
    'expo-router',
    './plugins/with-finder-android.cjs',
  ],
}

export default config
