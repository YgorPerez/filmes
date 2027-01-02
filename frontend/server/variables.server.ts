// The variables the site's server reads, each one described here, and their check as the server starts (#3492): a wrong
// value stops it before it listens, so the deploy keeps the version that is live. The engine describes and checks its own
// (`packages/engine/src/runtime/EngineError.ts`). On the VPS they come from `/opt/filmes/app.env` and the image (ADR 0006).
//
// None is required: without one, or with a blank one, something is off or has its default, as whoever reads it says. A
// value is wrong only when whoever reads it could do nothing with it, so an odd one that works still starts.
//
// Nothing here changes a value or gives one out: each is read where it is used, on each call, because a test sets some
// while the server runs. `.server.ts`: the build fails when code of the browser imports this file.
import { createPrivateKey } from 'node:crypto'
import {
  isServiceId,
  SERVICE_IDS,
  serviceNames,
} from '@filmes/engine/service-ids'
import { createEnv } from '@t3-oss/env-core'
import { Schema } from 'effect'
import { addonAddress } from './addons/address'
import { SOURCES as PUBLICATION_SOURCES } from './publications/store'

/** A variable that, when it is there, is `shape`. The words are ours: Effect's own would say the value. */
const variable = (shape: string, fits: (value: string) => boolean) =>
  Schema.toStandardSchemaV1(
    Schema.UndefinedOr(Schema.String).check(
      Schema.makeFilter((value) => !value?.trim() || fits(value)),
    ),
    { leafHook: () => shape, checkHook: () => shape },
  )

const text = variable('text', () => true)

const webAddress = variable('an http(s) address', (value) =>
  /^https?:$/.test(URL.parse(value)?.protocol ?? ''),
)

const addon = variable('an http(s) address ending in /', addonAddress)

/** The shape Google gives a receiver's id. */
const castReceiver = variable("a Cast receiver's id", (value) =>
  /^[0-9A-F]{8}$/.test(value),
)

const pushKey = variable('a P-256 private key, PKCS#8 in base64', (value) => {
  try {
    const { asymmetricKeyDetails } = createPrivateKey({
      key: Buffer.from(value, 'base64'),
      format: 'der',
      type: 'pkcs8',
    })
    return asymmetricKeyDetails?.namedCurve === 'prime256v1'
  } catch {
    // Not a key at all: the refusal says what it should be.
    return false
  }
})

const aesKey = variable(
  '32 bytes in base64',
  (value) => Buffer.from(value, 'base64').length === 32,
)

const json = variable('JSON', (value) => {
  try {
    JSON.parse(value)
    return true
  } catch {
    // The error quotes the value: the refusal says only what it should be.
    return false
  }
})

/** A name it does not know would leave on a service the Dono turned off. */
const services = variable(
  `a comma list of ${SERVICE_IDS.join(', ')}`,
  (value) => serviceNames(value).every(isServiceId),
)

export const VARIABLES = {
  // The site and its sign-in (`src/platform/server-env.ts` says what each is).
  APP_ORIGIN: webAddress,
  GOOGLE_CLIENT_ID: text,
  GOOGLE_CLIENT_SECRET: text,
  /** Read only when `APP_ORIGIN` is local: a stray one changes nothing. */
  GOOGLE_STUB_ORIGIN: text,
  FILMES_TRAKT_CLIENT_ID: text,
  FILMES_TRAKT_TOKEN_KEY: aesKey,
  FILMES_SIMKL_CLIENT_ID: text,
  FILMES_SIMKL_CLIENT_SECRET: text,
  FILMES_ANILIST_CLIENT_ID: text,
  FILMES_ANILIST_CLIENT_SECRET: text,
  FILMES_MAL_CLIENT_ID: text,
  FILMES_MAL_CLIENT_SECRET: text,
  /** `on` offers the connection to MyAnimeList (#4199). */
  FILMES_MAL_ON: text,
  /** The connected services that are off (#4193). */
  FILMES_CONNECTIONS_OFF: services,
  /** The weekly AniSkip dump and its markers are on unless explicitly off (#4202). */
  FILMES_ANISKIP: variable(
    'on or off',
    (value) => value === 'on' || value === 'off',
  ),
  /** The sources of publication dates that are off (#6362). */
  FILMES_PUBLICATIONS_OFF: variable(
    `a comma list of ${PUBLICATION_SOURCES.join(', ')}`,
    (value) =>
      value
        .split(',')
        .every((name) => PUBLICATION_SOURCES.some((s) => s === name.trim())),
  ),
  FILMES_VAPID_CHAVE: pushKey,

  // Files and folders. One that is not there yet is made, or `/saude` says so.
  AUTH_DATABASE_PATH: text,
  DATA_REPO_PATH: text,
  FILMES_DATABASE: text,
  /** The engine's too: here, only to put the subtitles beside it. */
  FILMES_USERS_DB: text,
  FILMES_SUBTITLES_DB: text,
  FILMES_MARKERS_DB: text,
  FILMES_CHECK_ENTRIES: text,
  FILMES_FILE_TRACKS: text,
  FILMES_PUBLICATIONS: text,
  FILMES_PLAYBACK_STAGES: text,
  FILMES_TV_CODES: text,

  // The Relatórios de falha: on with `on`, off with anything else.
  FILMES_FAILURE_REPORTS: text,
  FILMES_SOURCE_MAPS: text,
  FILMES_SOURCE_MAPS_KEY: text,

  // The id Google gave Finder's Cast receiver (#4029). Without it, Transmitir
  // is Google's, as before.
  FILMES_CAST_RECEIVER: castReceiver,

  // The app: its updates' folder, the file of the key that signs them, and
  // more certificates, of which the ones that are not one are skipped.
  FILMES_UPDATES: text,
  FILMES_UPDATES_KEY: text,
  FILMES_APP_CERTIFICATES: text,

  // Only the exact value "1" enables on-demand public seat checks.
  FILMES_CINEMARK: text,
  // The engine validates the date. Cinemas only checks whether it is pinned.
  FILMES_HOJE: text,

  // The addons and the subtitles' services.
  FILMES_TORRENTIO_URL: addon,
  FILMES_BRAZUCA_URL: addon,
  FILMES_COMET_URL: addon,
  FILMES_MEDIAFUSION_URL: addon,
  FILMES_MEDIAFUSION_PUBLIC_URL: addon,
  /** The admin's own, a list in JSON (#3601): a wrong entry, or a wrong list,
   * is left out with a warning, and the other addons still play. */
  FILMES_ADDONS: text,
  FILMES_OPENSUBTITLES_CHAVE: text,
  FILMES_SUBDL_CHAVE: text,
  FILMES_SUBSOURCE_CHAVE: text,

  /** The operator's own files (ADR 0014), in place of the addons'. Blank is
   * not unset here: it turns the addons off too. */
  FILMES_PLAYBACK_SOURCES: json,

  // The tests' and the e2e's: a service's stand-in, recordings, no network.
  FILMES_OPENSUBTITLES_URL: webAddress,
  FILMES_DEBRID_URL: webAddress,
  FILMES_DEEPL_URL: webAddress,
  FILMES_SEED_SCRAPE: text,
  FILMES_GRAVACOES: text,
  E2E_CINEMA_MAPS: json,
  E2E_CINEMA_REFRESH: json,
}

/** Throws when a variable of `env` is wrong, naming each one, never a value. */
export function checkVariables(env: NodeJS.ProcessEnv) {
  createEnv({
    server: VARIABLES,
    runtimeEnv: env,
    // Never by a global `window`, which a library may define: it would check
    // nothing. And never `emptyStringAsUndefined`: it deletes from `env`.
    isServer: true,
    onValidationError(issues) {
      const wrong = issues.map(
        ({ path: [name] = [], message }) =>
          `${typeof name === 'string' ? name : 'A variable'} is not ${message}`,
      )
      throw new Error(`The server did not start: ${wrong.join('; ')}.`)
    },
  })
}
