import { field, jsonText, list, truthy } from './json.ts'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import {
  Clock,
  Context,
  type Duration,
  Effect,
  Layer,
  Redacted,
  Result,
  Schedule,
  Schema,
} from 'effect'
import {
  Environment,
  type SourceKeyVariable,
  type EngineError,
} from '../runtime/EngineError.ts'
import { askingSource } from '../runtime/OpeningClock.ts'
import { Run } from '../runtime/Run.ts'
import type { SqliteError } from '../sqlite/Sqlite.ts'
import { SourceCache, type CachedAnswer } from './SourceCache.ts'
import { casefold, pyStrip } from '../compat/text.ts'
import { createHash } from 'node:crypto'
import { ACCESS_REVOKED, type ServiceConnection } from './connected-service.ts'
import type { ServiceId } from './service-ids.ts'

// An on-demand source: the cache first, then the API, and a warning instead of a failure
// (`filmes/sob_demanda/fonte.py`). OMDb, Does the Dog Die and TMDB each say how to ask their API; the rules they
// share are here:
//
// - The API key comes from an environment variable. Without it the source
//   warns once and answers nothing; the Recommendation goes on without it.
// - A transient failure (connection refused or dropped, timeout, HTTP 429
//   or 5xx) is tried again, up to `TRIES` times, 2 s and then 4 s apart. If
//   it persists, or for any other failure, the source warns once and stays
//   off until the request ends, so it does not wait for the timeout on
//   every film.
// - What the API answered, "not found" included, goes to the cache with
//   the source's validity. A failure does not.
// - With `FILMES_GRAVACOES=<dir>` the "network" is `<dir>/<folder>/<key>.json`
//   and a missing file is "not found": tests run without the network.
//   A network failure is recorded as `<key>.falha.json`,
//   `{"motivo": "...", "vezes": N}`: it fails the first N times in the
//   request and then reads `<key>.json`; without `vezes` it always fails.
// - A POST recording contains `request: { path, body }` and `response`.
//   A missing or mismatched request fails instead of pretending to write.

/** Seconds per HTTP request. */
const TIMEOUT = '10 seconds'
/** Tries for a transient failure. */
const TRIES = 3
/** The pause before the second try; it doubles for each one after. */
const PAUSE = '2 seconds'

/** The source did not answer as it should: the network, a refused key, a
 * usage limit. Only a transient one is tried again. */
export class SourceFailure extends Schema.TaggedError<
  SourceFailure,
  { readonly brand: unique symbol }
>()('SourceFailure', {
  /** Shown in the warning: "HTTP 503", "Request limit reached!". */
  reason: Schema.String,
  transient: Schema.Boolean,
  /** Seconds before the next request, when the server rate limits us. */
  retryAfter: Schema.optionalKey(Schema.Int),
}) {}

/** What the shared rules need to know about a source. */
export interface SourceProfile {
  /** As Evidence and warnings name it: "OMDb". */
  readonly name: string
  /** The cache's `fonte` and the recordings' folder: "omdb". */
  readonly folder: string
  /** Its state in the request (off, recorded failures). Two profiles of one
   * API (the TMDB of the import and the TMDB of the posters) share the
   * folder, not this. */
  readonly id: string
  readonly keyVariable: SourceKeyVariable
  readonly validityDays: number
  /** How long its `notFound` is kept; `validityDays` without it. */
  readonly notFoundDays?: number
  /** What happens without it, for the warning. */
  readonly withoutIt: string
  /** The body that stands for "not found". */
  readonly notFound: unknown
}

type RecordingProfile = Pick<SourceProfile, 'folder' | 'id' | 'notFound'>

/** Recordings for writes match the request body before returning a response. */
type RecordedPost = Readonly<{ path: string; body: unknown }>

/** How a source's request reaches an answer: the API, or the recordings. */
export class Transport extends Context.Service<
  Transport,
  {
    /** The answer for `key`, with transient failures tried again, up to
     * `tries` times in all. `live` asks the API once. */
    readonly answer: (
      profile: RecordingProfile,
      key: string,
      live: Effect.Effect<unknown, SourceFailure>,
      post?: RecordedPost,
      tries?: number,
    ) => Effect.Effect<unknown, SourceFailure, Run>
  }
>()('@filmes/engine/sources/Transport') {
  /** The network, with the 2 s and 4 s pauses between tries. */
  static readonly live: Layer.Layer<Transport> = Layer.succeed(
    Transport,
    Transport.of({
      answer: (_profile, _key, live, _post, tries = TRIES) =>
        askingSource(
          Effect.retry(live, {
            schedule: Schedule.exponential(PAUSE),
            times: tries - 1,
            while: (failure) =>
              failure.transient && failure.retryAfter === undefined,
          }),
        ),
    }),
  )

  /** The files under `dir`, tried again without pausing. */
  static readonly recorded = (dir: string): Layer.Layer<Transport> =>
    Layer.succeed(
      Transport,
      Transport.of({
        answer: (profile, key, _live, post, tries = TRIES) =>
          askingSource(
            Effect.retry(readRecording(dir, profile, key, post), {
              times: tries - 1,
              while: (failure) => failure.transient,
            }),
          ),
      }),
    )

  /** The recordings when `FILMES_GRAVACOES` is set, the network otherwise. */
  static readonly layer: Layer.Layer<Transport, never, Environment> =
    Layer.unwrap(
      Effect.gen(function* () {
        const { paths } = yield* Environment
        return paths.recordings === undefined
          ? Transport.live
          : Transport.recorded(paths.recordings)
      }),
    )
}

const RecordedFailure = Schema.Struct({
  motivo: Schema.Unknown,
  vezes: Schema.optionalKey(Schema.Int),
})

const readJson = (path: string): unknown =>
  JSON.parse(readFileSync(path, 'utf8'))

const readRecording = (
  dir: string,
  profile: RecordingProfile,
  key: string,
  post?: RecordedPost,
): Effect.Effect<unknown, SourceFailure, Run> =>
  Effect.gen(function* () {
    const path = join(dir, profile.folder, `${key}.json`)
    const read = () => (existsSync(path) ? readJson(path) : profile.notFound)
    const answer = post ? read() : undefined
    if (post && !isDeepStrictEqual(field(answer, 'request'), post))
      return yield* new SourceFailure({
        reason: 'gravação não corresponde ao POST',
        transient: false,
      })
    const failurePath = join(dir, profile.folder, `${key}.falha.json`)
    if (existsSync(failurePath)) {
      // A broken recording is a defect, as Python's KeyError was.
      const recorded = yield* Schema.decodeUnknownEffect(RecordedFailure)(
        readJson(failurePath),
      ).pipe(Effect.orDie)
      // Counting past `vezes` changes nothing: it only fails below it.
      const before = yield* (yield* Run).countRecordedFailure(profile.id, key)
      if (recorded.vezes === undefined || before < recorded.vezes)
        return yield* new SourceFailure({
          reason: String(recorded.motivo),
          transient: true,
        })
    }
    return post ? field(answer, 'response') : read()
  })

/** The `fetch` the sources call: the global one, unless an effect provides another (tests do, so no test reaches the
 * network). Plain `fetch`, not `effect/http`'s HttpClient: that module is flagged unstable, and the lint denies the warning. */
export const Fetch = Context.Reference<typeof globalThis.fetch>(
  '@filmes/engine/sources/Fetch',
  {
    defaultValue: () => globalThis.fetch,
  },
)

/** Whether the sources answer only from what the cache keeps: what it lacks
 * is no answer, with no request and no warning (#3962). */
export const KeptAnswersOnly = Context.Reference<boolean>(
  '@filmes/engine/sources/KeptAnswersOnly',
  { defaultValue: () => false },
)

const transient = (reason: string) =>
  new SourceFailure({ reason, transient: true })

/** What failed on the way: the deepest cause's message ("connect
 * ECONNREFUSED ..."), as Python shows the `URLError`'s reason. */
export const networkReason = (error: unknown): string => {
  let message = String(error)
  let cause = error
  while (cause instanceof Error) {
    message = cause.message
    cause = cause.cause
  }
  return message
}

/** Why a POST did not reach the source; its cause may quote what it sent. */
const NO_CONNECTION = 'erro de conexão'

// A rejected connection may include the grant or an address in its message.
// Keep only known network and store codes, including fetch's nested cause.
const connectionCodes = new Set([
  'ECONNRESET',
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ETIMEDOUT',
  'EACCES',
  'ENOSPC',
  'ERR_SQLITE_ERROR',
])

export const connectionFailure = (error: unknown) => {
  if (error instanceof Error && error.name === 'TimeoutError')
    return 'timed out'
  for (const item of [error, error instanceof Error ? error.cause : null]) {
    if (
      item &&
      typeof item === 'object' &&
      'code' in item &&
      typeof item.code === 'string' &&
      connectionCodes.has(item.code)
    )
      return item.code
  }
  return NO_CONNECTION
}
const NOT_JSON = 'resposta não é JSON'

/** Reads JSON within `TIMEOUT`, with the answer's headers. A 404 has a null
 * body, other errors fail. */
const requestAnswer = (
  url: string,
  headers: Readonly<Record<string, string>>,
  postBody?: string,
  timeout: Duration.Input = TIMEOUT,
): Effect.Effect<{ body: unknown; headers: Headers }, SourceFailure> =>
  Effect.gen(function* () {
    const fetch = yield* Fetch
    const response = yield* Effect.tryPromise({
      try: (signal) =>
        fetch(url, {
          headers: {
            Accept: 'application/json',
            'User-Agent': 'filmes',
            ...headers,
          },
          signal,
          ...(postBody !== undefined && {
            method: 'POST',
            body: postBody,
            redirect: 'error',
          }),
        }),
      catch: (error) =>
        transient(
          postBody === undefined ? networkReason(error) : NO_CONNECTION,
        ),
    })
    if (response.status === 404)
      return { body: null, headers: response.headers }
    if (response.status >= 400) {
      const header = response.headers.get('retry-after')
      const delay =
        response.status === 429 && header !== null
          ? /^\d+$/.test(header)
            ? Number(header)
            : Math.ceil(
                (Date.parse(header) - (yield* Clock.currentTimeMillis)) / 1000,
              )
          : 0
      return yield* new SourceFailure({
        ...(Number.isSafeInteger(delay * 1000) &&
          delay > 0 && { retryAfter: delay }),
        reason: `HTTP ${response.status}`,
        transient: response.status === 429 || response.status >= 500,
      })
    }
    const body = yield* Effect.tryPromise({
      try: () => response.text(),
      catch: (error) =>
        transient(
          postBody === undefined ? networkReason(error) : NO_CONNECTION,
        ),
    })
    const json = yield* Effect.try({
      try: (): unknown => JSON.parse(body),
      catch: () => new SourceFailure({ reason: NOT_JSON, transient: false }),
    })
    return { body: json, headers: response.headers }
  }).pipe(
    Effect.timeoutOrElse({
      duration: timeout,
      orElse: () => Effect.fail(transient('timed out')),
    }),
  )

const requestJson = (...request: Parameters<typeof requestAnswer>) =>
  Effect.map(requestAnswer(...request), ({ body }) => body)

export const getJson = (
  url: string,
  headers: Readonly<Record<string, string>> = {},
) => requestJson(url, headers)

/** `getJson` for a file of megabytes, which a slow line takes longer to
 * bring. */
export const getJsonFile = (url: string) =>
  requestJson(url, {}, undefined, '3 minutes')

const countOf = (header: string | null) =>
  header !== null && /^\d+$/.test(header) ? Number(header) : null

/** A page of a list, with how many pages the API's headers count: a page
 * with fewer items than asked for may not be the last. */
export const getPage = (
  url: string,
  headers: Readonly<Record<string, string>>,
) =>
  Effect.map(requestAnswer(url, headers), (answer) => ({
    items: answer.body,
    pages: Number(answer.headers.get('x-pagination-page-count')),
    /** How many items the whole list has, or null with no such header. */
    count: countOf(answer.headers.get('x-pagination-item-count')),
  }))

export const postJson = (
  url: string,
  headers: Readonly<Record<string, string>>,
  body: string,
) => requestJson(url, { ...headers, 'Content-Type': 'application/json' }, body)

/** What the log may say of a failure: its status, the network's code or that
 * the time ran out. The rest of a reason can quote an address. */
export const failureKind = ({ reason }: SourceFailure) =>
  /^(?:HTTP \d{3}(?:\/\d{3})?(?: [a-z_]{1,40})?|timed out|resposta não é JSON)$|\bE[A-Z_]{4,}\b/.exec(
    reason,
  )?.[0] ?? 'failed'

// The daily anime map needs no service-specific suffix after an HTTP
// status. Only known connection codes may come from a longer message.
export const mapDownloadFailure = (failure: SourceFailure) => {
  const status = /^HTTP [1-5]\d{2}\b/.exec(failure.reason)
  if (status) return status[0]
  const kind = failureKind(failure)
  return connectionCodes.has(kind) ||
    kind === 'timed out' ||
    kind === 'resposta não é JSON'
    ? kind
    : 'failed'
}

/** Logs why a request to a connected service failed: which one, at what, and
 * the kind of the failure, never a title nor a token. */
export const logServiceFailure = (
  service: ServiceId,
  doing: 'read' | 'send',
  failure: SourceFailure,
) =>
  Effect.logWarning(
    `connected service ${service}: ${doing} failed: ${failure.reason === NO_CONNECTION ? 'no connection' : failureKind(failure)}`,
  )

/** Asks a source for `key`: the cache, then (with the key, unless the
 * source is off in this request) the transport. `live` gets the API key.
 * A cached answer `current` rejects is asked for again, and serves when the
 * source gives no new one. An answer `accepts` refuses is not kept, and what
 * was cached serves instead. `undefined` when there is no answer: no key, or
 * the source failed. */
export type Obtain = (
  profile: SourceProfile,
  key: string,
  live: (apiKey: string) => Effect.Effect<unknown, SourceFailure>,
  current?: (cached: CachedAnswer) => boolean,
  accepts?: (body: unknown) => boolean,
) => Effect.Effect<CachedAnswer | undefined, EngineError | SqliteError, Run>

const validityDays = (profile: SourceProfile, answer: unknown) =>
  isDeepStrictEqual(answer, profile.notFound)
    ? (profile.notFoundDays ?? profile.validityDays)
    : profile.validityDays

export const makeObtain: Effect.Effect<
  Obtain,
  never,
  Environment | SourceCache | Transport
> = Effect.gen(function* () {
  const { sourceKeys } = yield* Environment
  const cache = yield* SourceCache
  const transport = yield* Transport

  return (profile, key, live, current = () => true, accepts = () => true) =>
    Effect.gen(function* () {
      const run = yield* Run
      const keptOnly = yield* KeptAnswersOnly
      const from = keptOnly ? cache.peek : cache.read
      const read = yield* from(profile.folder, key, run.today)
      if (read !== undefined && current(read)) return read
      if (keptOnly) return read
      if (yield* run.isSourceDisabled(profile.id)) {
        yield* run.leaveUnanswered(profile.id)
        return read
      }
      // Films ask at once (`ON_DEMAND_CONCURRENCY`): the first to fail
      // warns, and the others that were already waiting say nothing.
      const disable = (warning: string, failure?: string) =>
        Effect.gen(function* () {
          if (yield* run.isSourceDisabled(profile.id)) return
          yield* run.disableSource(profile.id, failure)
          yield* run.warn(warning)
        })

      const apiKey = sourceKeys[profile.keyVariable]
      if (apiKey === undefined) {
        yield* disable(
          `${profile.name} sem chave de API (defina ${profile.keyVariable}); ${profile.withoutIt}`,
        )
        return read
      }
      const answer = yield* Effect.result(
        transport.answer(profile, key, live(Redacted.value(apiKey))),
      )
      if (Result.isFailure(answer)) {
        yield* disable(
          `${profile.name} não respondeu (${answer.failure.reason}); ${profile.withoutIt}`,
          failureKind(answer.failure),
        )
        return read
      }
      if (!accepts(answer.success)) return read
      return yield* cache.write(
        profile.folder,
        key,
        answer.success,
        run.today,
        validityDays(profile, answer.success),
      )
    })
})

// Where to watch a film in Brazil (#478): TMDB's `/movie/<id>/watch/providers`, whose data is JustWatch's. Only
// `results.BR` counts. The offers keep TMDB's kinds (`flatrate` is a subscription, `free`, `ads` free with ads,
// `rent`, `buy`), each in TMDB's `display_priority` order. The link is the TMDB watch page, which sends to
// JustWatch: TMDB gives no deep link to the provider. JustWatch's terms ask for `JUSTWATCH_ATTRIBUTION` wherever
// this shows, beside TMDB's.

export const JUSTWATCH_NAME = 'JustWatch'
export const JUSTWATCH_ATTRIBUTION = {
  source: JUSTWATCH_NAME,
  text: 'Dados de onde assistir: JustWatch.',
} as const

const LOGOS = 'https://image.tmdb.org/t/p/w92'

export const WATCH_PROVIDER_KINDS = [
  'flatrate',
  'free',
  'ads',
  'rent',
  'buy',
] as const

export type WatchProviderKind = (typeof WATCH_PROVIDER_KINDS)[number]

/** One service that offers the film. */
export interface WatchProvider {
  /** TMDB's provider id. */
  readonly id: number
  readonly name: string
  /** The logo's URL, at w92; null when TMDB has none. */
  readonly logo: string | null
}

/** Where to watch a film in Brazil. Every kind is there, empty with no
 * offer of it; a film TMDB has with no entry for Brazil has them all
 * empty and no link. */
export type WatchProviders = {
  /** TMDB's watch page for Brazil. */
  readonly link: string | null
  /** `YYYY-MM-DD`: the day TMDB gave this answer, the cache's (#1175). */
  readonly checkedOn: string
} & { readonly [K in WatchProviderKind]: ReadonlyArray<WatchProvider> }

const priority = (offer: unknown) => {
  const value = field(offer, 'display_priority')
  return typeof value === 'number' ? value : Number.POSITIVE_INFINITY
}

/** TMDB's names that are not what the service calls itself in Brazil
 * (#938): one name per service, so "Disney Plus" on one list and
 * "Disney+" on another read the same. Apple TV+ became Apple TV in 2025,
 * which TMDB lists apart from Apple's store under the same name: on the
 * Casa's list the two are one service (`streamingServicesOf`). */
const SERVICE_NAMES: Readonly<Record<string, string>> = {
  'Disney Plus': 'Disney+',
  'Paramount Plus': 'Paramount+',
  'Star Plus': 'Star+',
  'Apple TV Plus': 'Apple TV',
  'Apple TV+': 'Apple TV',
  'Apple iTunes': 'Apple TV',
  'Claro tv+': 'Claro TV+',
  'Google Play Movies': 'Google Play Filmes',
}

/** The name the service goes by. */
const serviceName = (tmdb: string) => SERVICE_NAMES[tmdb] ?? tmdb

/** Two names of one service: case and spacing aside. */
const nameKey = (name: string) => name.toLowerCase().replace(/\s+/g, '')

/** The first of each name, in the order given. */
const onePerName = <T extends WatchProvider>(
  providers: ReadonlyArray<T>,
): T[] =>
  providers.filter(
    (provider, i) =>
      providers.findIndex((p) => nameKey(p.name) === nameKey(provider.name)) ===
      i,
  )

const providerOf = (offer: unknown): WatchProvider | undefined => {
  const id = field(offer, 'provider_id')
  const name = serviceName(jsonText(field(offer, 'provider_name')))
  if (!Number.isSafeInteger(id) || name === '') return undefined
  const logo = jsonText(field(offer, 'logo_path'))
  return {
    id: id as number,
    name,
    logo: logo.startsWith('/') ? `${LOGOS}${logo}` : null,
  }
}

const offersOf = (country: unknown, kind: WatchProviderKind) =>
  onePerName(
    [...list(field(country, kind))]
      .sort((a, b) => priority(a) - priority(b))
      .map(providerOf)
      .filter((provider) => provider !== undefined),
  )

/** The Brazilian offers of a watch/providers answer, fetched on
 * `checkedOn`. */
export const watchProvidersOf = (
  body: unknown,
  checkedOn: string,
): WatchProviders => {
  const brazil = field(field(body, 'results'), 'BR')
  const link = jsonText(field(brazil, 'link'))
  return {
    link: link.startsWith('https://') ? link : null,
    checkedOn,
    flatrate: offersOf(brazil, 'flatrate'),
    free: offersOf(brazil, 'free'),
    ads: offersOf(brazil, 'ads'),
    rent: offersOf(brazil, 'rent'),
    buy: offersOf(brazil, 'buy'),
  }
}

/** A streaming service of Brazil, as a Casa says it has one (#494). */
export interface StreamingService extends WatchProvider {
  /** TMDB's other ids under the same name (#938), the least common
   * first: one a Casa stored before is this service. */
  readonly aliases: ReadonlyArray<number>
}

const brazilPriority = (offer: unknown) => {
  const value = field(field(offer, 'display_priorities'), 'BR')
  return typeof value === 'number' ? value : priority(offer)
}

/** The services of a `/watch/providers/movie?watch_region=BR` answer, the most common in Brazil first (TMDB's Brazilian
 * display priority), each once: the ids under one name are one service, the most common's id with the others as its aliases. */
export const streamingServicesOf = (
  body: unknown,
): ReadonlyArray<StreamingService> => {
  const all = [...list(field(body, 'results'))]
    .sort((a, b) => brazilPriority(a) - brazilPriority(b))
    .map(providerOf)
    .filter((provider) => provider !== undefined)
    .filter(
      (provider, i, all) => all.findIndex((p) => p.id === provider.id) === i,
    )
  return onePerName(all).map((service) => ({
    ...service,
    aliases: all
      .filter(
        (p) => p.id !== service.id && nameKey(p.name) === nameKey(service.name),
      )
      .map((p) => p.id),
  }))
}

/** The service of `id`, by its own id or an alias. */
export const serviceWithId = <T extends StreamingService>(
  services: ReadonlyArray<T>,
  id: number,
): T | undefined => services.find((s) => s.id === id || s.aliases.includes(id))

/** The ids that are the same service as each of `ids` (#1186): its own id
 * and its aliases, so Apple's store (2) is the Apple TV (350) asked. An id
 * no service has stays as it is. */
export const sameServiceIds = (
  services: ReadonlyArray<StreamingService>,
  ids: ReadonlySet<number>,
): ReadonlySet<number> =>
  new Set(
    [...ids].flatMap((id) => {
      const service = serviceWithId(services, id)
      return service === undefined ? [id] : [id, service.id, ...service.aliases]
    }),
  )

/** All the TMDB ids of the service a Casa stored as `id` (#1696); without
 * TMDB's list of services (`known` null), just `id`. */
export const serviceIds = (
  known: ReadonlyArray<StreamingService> | null,
  id: number,
): ReadonlySet<number> =>
  known === null ? new Set([id]) : sameServiceIds(known, new Set([id]))

// OMDb: the `Rated` field, for the child Restrição when no local source has an age rating
// (`filmes/sob_demanda/omdb.py`), and the critics' score (Rotten Tomatoes, Metacritic) of the same answer (#282).
// Cached for 30 days; the key is FILMES_OMDB_CHAVE.
//
// OMDb's terms forbid building an index: only a film that would reach a Session's top 50 is looked up.
//
// The age rating and the critics' score are two profiles of one API, like TMDB's: one cache, and each is turned off
// and warns with its own consequence. Without the key the critics' score asks nothing and does not warn: it is a
// bonus the order does without, and the child Restrição already says the key is missing when it needs it.

export const OMDB_NAME = 'OMDb'
const URL = 'https://www.omdbapi.com/'

const PROFILE: SourceProfile = {
  name: OMDB_NAME,
  folder: 'omdb',
  id: 'omdb',
  keyVariable: 'FILMES_OMDB_CHAVE',
  validityDays: 30,
  withoutIt: 'filmes sem classificação local saem da Sessão com criança',
  notFound: { Response: 'False', Error: 'Movie not found!' },
}

const CRITICS_PROFILE: SourceProfile = {
  ...PROFILE,
  id: 'omdb-critics',
  withoutIt: 'os filmes saem sem a nota da crítica',
}

/** A film's age rating as OMDb gives it. */
export interface OmdbRating {
  /** As it came: "PG-13", "Not Rated". */
  readonly rated: string
  /** The day it was fetched. */
  readonly date: string
  readonly factId: string
}

/** The critics' score of a film, each from 0 to 100. */
interface OmdbCritics {
  /** The Tomatometer: "93%". */
  readonly rottenTomatoes: number | undefined
  /** The Metascore: "81". */
  readonly metacritic: number | undefined
  /** The day it was fetched. */
  readonly date: string
}

/** A whole number from 0 to 100 at the start of `value` ("93%", "81/100",
 * "81"); `undefined` for "N/A" and anything else. */
const score = (value: unknown): number | undefined => {
  const match = /^\s*(\d{1,3})(?:%|\/100)?\s*$/u.exec(jsonText(value))
  if (match === null) return undefined
  const number = Number(match[1])
  return number <= 100 ? number : undefined
}

/** The `Value` of the `Ratings` entry from `source`. */
const ratingFrom = (body: unknown, source: string): unknown =>
  field(
    list(field(body, 'Ratings')).find(
      (entry) => field(entry, 'Source') === source,
    ),
    'Value',
  )

export class Omdb extends Context.Service<
  Omdb,
  {
    /** The film's `Rated`, or `undefined` with no answer or no value. */
    readonly ageRating: (
      imdbId: string,
    ) => Effect.Effect<OmdbRating | undefined, EngineError | SqliteError, Run>
    /** The film's critics' score, or `undefined` with no key, no answer or
     * neither score. */
    readonly critics: (
      imdbId: string,
    ) => Effect.Effect<OmdbCritics | undefined, EngineError | SqliteError, Run>
  }
>()('@filmes/engine/sources/Omdb') {
  static readonly layer: Layer.Layer<
    Omdb,
    never,
    Environment | SourceCache | Transport
  > = Layer.effect(
    Omdb,
    Effect.gen(function* () {
      const obtain = yield* makeObtain
      const hasKey =
        (yield* Environment).sourceKeys[PROFILE.keyVariable] !== undefined

      const live = (imdbId: string) => (apiKey: string) =>
        Effect.flatMap(
          getJson(
            `${URL}?${new URLSearchParams({ i: imdbId, apikey: apiKey })}`,
          ),
          (body) => {
            if (body === null) return Effect.succeed(PROFILE.notFound)
            const error = jsonText(field(body, 'Error'))
            const folded = casefold(error)
            // "Invalid API key!", "No API key provided.", "Request limit
            // reached!": true for every film, so the source goes off.
            if (
              field(body, 'Response') === 'False' &&
              (folded.includes('api key') || folded.includes('limit'))
            )
              return Effect.fail(
                new SourceFailure({ reason: error, transient: false }),
              )
            // "Movie not found!", "Incorrect IMDb ID.": only this film is
            // left without information.
            return Effect.succeed(body)
          },
        )

      return Omdb.of({
        ageRating: (imdbId) =>
          Effect.map(obtain(PROFILE, imdbId, live(imdbId)), (answer) => {
            if (
              answer === undefined ||
              field(answer.body, 'Response') !== 'True'
            )
              return undefined
            const rated = pyStrip(jsonText(field(answer.body, 'Rated')))
            if (rated === '' || rated === 'N/A') return undefined
            return {
              rated,
              date: answer.fetchedOn,
              factId: `${PROFILE.folder}:${imdbId}`,
            }
          }),
        critics: (imdbId) =>
          hasKey
            ? Effect.map(
                obtain(CRITICS_PROFILE, imdbId, live(imdbId)),
                (answer) => {
                  if (
                    answer === undefined ||
                    field(answer.body, 'Response') !== 'True'
                  )
                    return undefined
                  const rottenTomatoes = score(
                    ratingFrom(answer.body, 'Rotten Tomatoes'),
                  )
                  const metacritic =
                    score(field(answer.body, 'Metascore')) ??
                    score(ratingFrom(answer.body, 'Metacritic'))
                  if (rottenTomatoes === undefined && metacritic === undefined)
                    return undefined
                  return {
                    rottenTomatoes,
                    metacritic,
                    date: answer.fetchedOn,
                  }
                },
              )
            : Effect.undefined,
      })
    }),
  )
}

// Does the Dog Die: yes and no votes per content topic ("a dog dies"), for the trigger Restrição
// (`filmes/sob_demanda/ddd.py`). Cached for 30 days; the key is FILMES_DDD_CHAVE.
//
// The terms forbid downloading the base and ask for "Powered by DoesTheDogDie.com" on every screen that shows the
// data: only a film that would reach the top 50 is looked up, and the topic's text is quoted as it came.
//
// The lookup is by IMDb id; the cached answer is the film's page (`item` and `topicItemStats`), in the site's old
// public API format.

export const DDD_NAME = 'Does the Dog Die'
export const DDD_ATTRIBUTION = 'Powered by DoesTheDogDie.com'
const DoesTheDogDieURL = 'https://www.doesthedogdie.com'

/** The source's id in the run (`Run.isSourceDisabled`). */
export const DDD_SOURCE_ID = 'ddd'

const DoesTheDogDiePROFILE: SourceProfile = {
  name: DDD_NAME,
  folder: 'ddd',
  id: DDD_SOURCE_ID,
  keyVariable: 'FILMES_DDD_CHAVE',
  validityDays: 30,
  withoutIt: 'o gatilho fica sem informação e nenhum filme sai por ele',
  notFound: {},
}

/** One topic's votes for a film. */
export interface Topic {
  /** As Does the Dog Die writes it: "a dog dies". */
  readonly name: string
  readonly yes: number
  readonly no: number
}

/** The topics Does the Dog Die has for a film. */
export interface Topics {
  /** By name, question ("Does the dog die") or id, stripped and casefolded;
   * the first topic wins a shared key. */
  readonly byKey: ReadonlyMap<string, Topic>
  /** The day it was fetched. */
  readonly date: string
  readonly factId: string
}

/** The topic asked for by name, question or id, in any case. */
export const findTopic = (topics: Topics, request: string): Topic | undefined =>
  topics.byKey.get(casefold(pyStrip(request)))

/** What the votes say of a topic: 3 or more and more yes than no is
 * `yes`, 3 or more and more no than yes is `no`, anything else `unclear`.
 * The Gatilho takes a film out on `yes`; the Notas de conteúdo show all
 * three. */
export type TopicState = 'yes' | 'no' | 'unclear'

const MIN_VOTES = 3

export const topicState = ({ yes, no }: Topic): TopicState => {
  if (yes + no < MIN_VOTES || yes === no) return 'unclear'
  return yes > no ? 'yes' : 'no'
}

/** Python's `int()` of a vote count. */
const count = (value: unknown): number =>
  truthy(value) ? Math.trunc(Number(value)) : 0

export class DoesTheDogDie extends Context.Service<
  DoesTheDogDie,
  {
    /** The film's topics, or `undefined` with no answer. `withoutIt` is
     * what the missing-key or failure warning says is lost (the Gatilho's,
     * by default). */
    readonly topics: (
      imdbId: string,
      withoutIt?: string,
    ) => Effect.Effect<Topics | undefined, EngineError | SqliteError, Run>
  }
>()('@filmes/engine/sources/DoesTheDogDie') {
  static readonly layer: Layer.Layer<
    DoesTheDogDie,
    never,
    Environment | SourceCache | Transport
  > = Layer.effect(
    DoesTheDogDie,
    Effect.gen(function* () {
      const obtain = yield* makeObtain

      const live = (imdbId: string) => (apiKey: string) =>
        Effect.gen(function* () {
          const headers = { 'X-API-KEY': apiKey }
          const search = yield* getJson(
            `${DoesTheDogDieURL}/dddsearch?${new URLSearchParams({ imdb: imdbId })}`,
            headers,
          )
          const [first] = list(field(search, 'items'))
          if (first === undefined) return DoesTheDogDiePROFILE.notFound
          const page = yield* getJson(
            `${DoesTheDogDieURL}/media/${String(field(first, 'id'))}`,
            headers,
          )
          return truthy(page) ? page : DoesTheDogDiePROFILE.notFound
        })

      return DoesTheDogDie.of({
        topics: (imdbId, withoutIt = DoesTheDogDiePROFILE.withoutIt) =>
          Effect.map(
            obtain(
              { ...DoesTheDogDiePROFILE, withoutIt },
              imdbId,
              live(imdbId),
            ),
            (answer) => {
              const stats = list(field(answer?.body, 'topicItemStats'))
              if (answer === undefined || stats.length === 0) return undefined
              const byKey = new Map<string, Topic>()
              for (const stat of stats) {
                const topic = field(stat, 'topic')
                const name = field(topic, 'name')
                if (!truthy(name)) continue
                const found: Topic = {
                  name: String(name),
                  yes: count(field(stat, 'yesSum')),
                  no: count(field(stat, 'noSum')),
                }
                for (const key of [
                  name,
                  field(topic, 'doesName'),
                  field(topic, 'id'),
                ])
                  if (typeof key === 'string' || typeof key === 'number') {
                    const folded = casefold(pyStrip(String(key)))
                    if (!byKey.has(folded)) byKey.set(folded, found)
                  }
              }
              return {
                byKey,
                date: answer.fetchedOn,
                factId: `${DoesTheDogDiePROFILE.folder}:${imdbId}`,
              }
            },
          ),
      })
    }),
  )
}

/** Trakt refused the Pessoa's refresh token (`invalid_grant`): the app dropped
 * the grant, and she has to connect again. */
export const TRAKT_REVOKED: typeof ACCESS_REVOKED = ACCESS_REVOKED

/** What she is told when Trakt refused her grant, on a read or a send. */
export const traktRevokedWarning = (name: string) =>
  `O Trakt de ${name} recusou a conexão; reconecte o Trakt para voltar a ler e enviar o histórico.`

/** Her Trakt, as the app supplies it. */
export type TraktConnection = ServiceConnection

export const TraktAccess = Context.Reference<TraktConnection | null>(
  '@filmes/engine/sources/TraktAccess',
  {
    defaultValue: () => null,
  },
)

const TraktPROFILE = { folder: 'trakt', id: 'trakt', notFound: null }
const SKIPPED = Symbol('no Trakt consent')

const failure = (reason: string) =>
  new SourceFailure({ reason, transient: false })

/** What a send posts: films, episodes or both, as Trakt's sync takes them. */
export interface TraktItems {
  readonly movies?: ReadonlyArray<unknown>
  readonly shows?: ReadonlyArray<unknown>
  readonly episodes?: ReadonlyArray<unknown>
  /** History ids, each one play to remove (#1745). */
  readonly ids?: ReadonlyArray<number | string>
}

/** Where a send posts: an addition, or a removal (#1745). */
export type TraktSyncPath =
  | 'watchlist'
  | 'watchlist/remove'
  | 'history'
  | 'ratings'
  | 'history/remove'
  | 'ratings/remove'
  | 'hidden/dropped'
  | 'hidden/dropped/remove'

/** The IMDb ids in Trakt's `not_found.movies`, `not_found.shows` and `not_found.episodes`, or `null` when the answer has
 * none of the lists (a removal's `not_found.ids` counts as one). */
const notFound = (response: unknown): ReadonlyArray<string> | null => {
  const missing = field(response, 'not_found')
  const lists = [
    field(missing, 'movies'),
    field(missing, 'shows'),
    field(missing, 'episodes'),
  ].filter(Array.isArray)
  if (lists.length === 0 && !Array.isArray(field(missing, 'ids'))) return null
  return lists.flat().flatMap((item: unknown) => {
    const imdb = field(field(item, 'ids'), 'imdb')
    return typeof imdb === 'string' ? [imdb] : []
  })
}

// Only the date is known: noon UTC keeps it in the app's time zone, and tells a play the Finder sent. Trakt does not look
// for duplicates, so the same play posted twice is two plays, whatever its time.
export const traktTimestamp = (date: string) => `${date}T12:00:00.000Z`

/** What she is told of plays that Trakt may have taken without saying so. */
export const TRAKT_UNSURE =
  'O Trakt não confirmou o envio, e não dá para saber se ele chegou. Confira o histórico no Trakt.'

/** Whether a send has plays out that Trakt did not answer for. */
const PlaysOut = Context.Reference<{ unanswered: boolean }>(
  '@filmes/engine/sources/PlaysOut',
  { defaultValue: () => ({ unanswered: false }) },
)

/** Whether Trakt may have taken a POST that failed so. */
const mayHaveArrived = ({ reason, transient }: SourceFailure) =>
  reason === NOT_JSON || (transient && reason !== 'HTTP 429')

/** Runs a send to Trakt after the write it follows: the warnings it
 * gathered, with `failed` added when Trakt failed, took too long or the
 * send broke, or `unsure` when plays may have arrived all the same. The
 * write stays either way. */
export const guardTraktSend = <E, R>(
  failed: string,
  send: (warnings: string[]) => Effect.Effect<ReadonlyArray<string>, E, R>,
  unsure: string = failed,
): Effect.Effect<ReadonlyArray<string>, never, R> => {
  const warnings: string[] = []
  const out = { unanswered: false }
  const ended = () => [...warnings, out.unanswered ? unsure : failed]
  return send(warnings).pipe(
    Effect.provideService(PlaysOut, out),
    // Leave room for the write under the web proxy's timeout.
    Effect.timeoutOrElse({
      duration: '45 seconds',
      orElse: () =>
        logServiceFailure('trakt', 'send', transient('timed out')).pipe(
          Effect.map(ended),
        ),
    }),
    Effect.tapError((error) =>
      error instanceof SourceFailure
        ? logServiceFailure('trakt', 'send', error)
        : Effect.logWarning(
            'connected service trakt: send failed: not at the service',
          ),
    ),
    // A bug, not Trakt: logged without the tokens or the request, and the
    // write still answers with the warning.
    Effect.catchDefect((defect) =>
      Effect.logError(
        'Trakt sync defect',
        defect instanceof Error ? `${defect.name}: ${defect.message}` : '',
      ).pipe(Effect.map(ended)),
    ),
    Effect.orElseSucceed(ended),
  )
}

/** Logs why a send failed, and keeps whether its plays may be there. */
const noteFailedSend =
  (kind: TraktSyncPath, out: { unanswered: boolean }) =>
  (failed: SourceFailure) => {
    out.unanswered = kind === 'history' && mayHaveArrived(failed)
    return Effect.logWarning('Trakt send failed', {
      kind,
      why: failureKind(failed),
      unanswered: out.unanswered,
    })
  }

/** Posts `body` to the Pessoa's Trakt. `null` when she has not consented,
 * `TRAKT_REVOKED` when her grant was refused; otherwise the titles Trakt did
 * not find, which are a gap in its data and not a failure: the rest was
 * written. Plays are posted once: Trakt would take a second try as a second
 * play. The rest may go again and changes nothing. */
export const writeTrakt = (
  kind: TraktSyncPath,
  body: TraktItems,
  connection: TraktConnection,
  person: string,
) =>
  Effect.gen(function* () {
    const transport = yield* Transport
    const { paths } = yield* Environment
    const tokenFor = Effect.tryPromise({
      try: (signal) => connection.accessToken(person, signal),
      catch: () => failure('não deu para ler a conexão com o Trakt'),
    })
    if (paths.recordings !== undefined) {
      const token = yield* tokenFor
      if (!token) return null
      if (token === TRAKT_REVOKED) return TRAKT_REVOKED
    }
    const path = kind.startsWith('hidden/') ? `/users/${kind}` : `/sync/${kind}`
    const json = JSON.stringify(body)
    const hash = createHash('sha256').update(json).digest('hex').slice(0, 12)
    const out = yield* PlaysOut
    const plays = kind === 'history'
    out.unanswered = plays
    const response = yield* transport
      .answer(
        TraktPROFILE,
        `post-${kind.replaceAll('/', '-')}-${hash}`,
        Effect.gen(function* () {
          // Recheck consent before each attempt, including retries.
          const token = yield* tokenFor
          if (!token) return SKIPPED
          if (token === TRAKT_REVOKED) return TRAKT_REVOKED
          return yield* postJson(
            `https://api.trakt.tv${path}`,
            {
              Authorization: `Bearer ${token}`,
              'trakt-api-key': connection.clientId,
              'trakt-api-version': '2',
            },
            json,
          )
        }),
        { path, body },
        plays ? 1 : TRIES,
      )
      .pipe(Effect.tapError(noteFailedSend(kind, out)))
    const missing =
      response === SKIPPED || response === TRAKT_REVOKED
        ? []
        : notFound(response)
    if (missing === null)
      return yield* failure('o Trakt respondeu sem a lista de não encontrados')
    out.unanswered = false
    if (response === SKIPPED) return null
    return response === TRAKT_REVOKED ? TRAKT_REVOKED : missing
  })

/** Items per page asked of Trakt: the most it gives. It cuts a higher number down to its own cap without a word. */
const PAGE = 250
/** Pages read at most: 50,000 items. */
const PAGES = 200
/** Trakt takes 500 reads in 5 minutes from an account. */
const PAGES_AT_ONCE = 4
/** Tries at a list that changes while its pages are read. */
const PAGED_TRIES = 3

/** What reading a Trakt profile can meet: no such user, or a private one. */
type TraktReadFailure = 'missing' | 'private'

/** The lists of a Trakt profile, as the API gives them: the same items the
 * Raw Export's JSONs hold. */
export interface TraktLists {
  readonly history: ReadonlyArray<unknown>
  readonly ratings: ReadonlyArray<unknown>
  readonly watchlist: ReadonlyArray<unknown>
  /** Its Séries de TV (#515), by the snapshot's keys: a list that did not
   * answer is left out. */
  readonly shows: Partial<Record<TraktShowList, ReadonlyArray<unknown>>>
  /** Why a list of the shows did not answer, or null. */
  readonly showsFailed: string | null
  /** The lists that did not come whole: what they lack may be there. */
  readonly cut: ReadonlyArray<TraktList>
}

/** The snapshot's keys of a profile's Séries de TV lists (#515). */
export const TRAKT_SHOW_LISTS = [
  'episodeHistory',
  'showRatings',
  'episodeRatings',
  'showWatchlist',
  'droppedShows',
] as const

type TraktShowList = (typeof TRAKT_SHOW_LISTS)[number]
/** The snapshot's keys of every list of a profile. */
export type TraktList = 'history' | 'ratings' | 'watchlist' | TraktShowList

/** A list as Trakt gave it. */
interface TraktListed {
  readonly items: ReadonlyArray<unknown>
  /** Every item of it came: what is not in it is not there. */
  readonly whole: boolean
}

interface TraktPage {
  readonly items: ReadonlyArray<unknown>
  readonly pages: number
  readonly count: number | null
}

/** What makes an item the same on two pages: a play and a watchlist entry
 * have a number; a Nota is all there is of it. */
const itemKey = (item: unknown) => JSON.stringify(field(item, 'id') ?? item)

/** Joins pages. An item that moved to the next page while they were read is
 * in both, and counts once. */
const joined = (pages: readonly TraktPage[]) => {
  const seen = new Set<string>()
  return pages.flatMap(({ items }) => {
    const fresh = items.filter((item) => !seen.has(itemKey(item)))
    for (const item of items) seen.add(itemKey(item))
    return fresh
  })
}

const isSamePage = (a: TraktPage, b: TraktPage) =>
  a.count === b.count &&
  isDeepStrictEqual(a.items.map(itemKey), b.items.map(itemKey))

/** The recordings' name of a profile: `me` (the connected account) or the
 * username, lower case. */
const recordingUser = (user: string) => user.toLowerCase()

/** The pages of a Trakt profile's lists: `user` is `me` with the Pessoa's
 * `token`, or a public username with the client id alone. Recorded as
 * `get-<user>-<key>-<page>.json`. */
const traktPages = (user: string, clientId: string, token: string | null) => {
  const headers = {
    'trakt-api-key': clientId,
    'trakt-api-version': '2',
    ...(token !== null && { Authorization: `Bearer ${token}` }),
  }
  const base = 'https://api.trakt.tv/users'
  const own = `${base}/${encodeURIComponent(user)}`
  const name = recordingUser(user)
  const read = (path: string, key: string, page: number) =>
    Effect.gen(function* () {
      const transport = yield* Transport
      const answer = yield* transport.answer(
        TraktPROFILE,
        `get-${name}-${key}-${page}`,
        getPage(
          `${path === DROPPED ? base : own}${path}?page=${page}&limit=${PAGE}`,
          headers,
        ),
      )
      const items = field(answer, 'items')
      const count = field(answer, 'count')
      return Array.isArray(items)
        ? ({
            items,
            pages: Number(field(answer, 'pages')) || 0,
            count: typeof count === 'number' ? count : null,
          } satisfies TraktPage)
        : null
    })
  /** A page after the first: without it the list is not whole. */
  const next = (path: string, key: string, page: number) =>
    Effect.filterOrFail(
      read(path, key, page),
      (answer) => answer !== null,
      () => failure('a página seguinte veio sem a lista'),
    )

  return { read, next }
}

type TraktPages = ReturnType<typeof traktPages>

/** With no counts Trakt gave all there is, or says so with an empty page:
 * a list that takes no pages answers each of them the same. */
const uncounted = Effect.fnUntraced(function* (
  { next }: TraktPages,
  path: string,
  key: string,
  first: TraktPage,
) {
  const all = [first]
  while (all.at(-1)!.items.length > 0) {
    if (all.length === PAGES) return { items: joined(all), cut: 'ceiling' }
    const page = yield* next(path, key, all.length + 1)
    if (page.items.length > 0 && isSamePage(page, first)) break
    all.push(page)
  }
  const items = joined(all)
  // Trakt counts every list of hers: an empty one with no count is no answer.
  if (items.length === 0) return { items, cut: 'uncounted' }
  const moved =
    items.length !== all.reduce((n, page) => n + page.items.length, 0) ||
    (all.length > 1 && !isSamePage(first, yield* next(path, key, 1)))
  return { items, cut: moved ? 'moved' : null }
})

/** One try at every page of a list, with why it may lack an item. */
const once = Effect.fnUntraced(function* (
  pages: TraktPages,
  path: string,
  key: string,
) {
  const { read, next } = pages
  const first = yield* read(path, key, 1).pipe(
    Effect.catchTag('SourceFailure', (failure) =>
      /^HTTP 40[13]$/.test(failure.reason)
        ? Effect.succeed('private' as const)
        : Effect.fail(failure),
    ),
  )
  if (first === 'private') return first
  if (first === null) return 'missing' as const
  if (first.count === null) return yield* uncounted(pages, path, key, first)
  const last = Math.min(first.pages, PAGES)
  const rest = yield* Effect.forEach(
    Array.from({ length: Math.max(last - 1, 0) }, (_, i) => i + 2),
    (page) => next(path, key, page),
    { concurrency: PAGES_AT_ONCE },
  )
  const all = [first, ...rest]
  const items = joined(all)
  if (first.pages > PAGES) return { items, cut: 'ceiling' }
  // What she adds or takes out meanwhile shifts the pages, and an item can
  // fall between two of them.
  const moved =
    all.some(({ count }) => count !== first.count) ||
    (all.length > 1 && !isSamePage(first, yield* next(path, key, 1)))
  if (moved) return { items, cut: 'moved' }
  return { items, cut: items.length === first.count ? null : 'short' }
})

/** Every page of a list, or why the first one did not come: no such user,
 * or a 401 or 403. A later page that fails fails the read. */
const traktList = Effect.fnUntraced(function* (
  pages: TraktPages,
  path: string,
  key: string,
) {
  for (let tries = 1; ; tries++) {
    const answer = yield* once(pages, path, key)
    if (typeof answer === 'string') return answer satisfies TraktReadFailure
    const { items, cut } = answer
    if (cut === 'moved' && tries < PAGED_TRIES) continue
    if (cut !== null)
      yield* Effect.logWarning('Trakt list not whole', { list: key, cut })
    return { items, whole: cut === null } satisfies TraktListed
  }
})

/** The films her own Trakt account has (#1301): its whole movie history
 * and its movie ratings, read with her `token`, as `readTraktLists` reads
 * them (the same recordings). `whole` when nothing of either is missing. */
export const readOwnTraktFilms = (clientId: string, token: string) =>
  Effect.gen(function* () {
    const pages = traktPages('me', clientId, token)
    const history = yield* traktList(pages, '/history/movies', 'history')
    if (typeof history === 'string') return history
    const ratings = yield* traktList(pages, '/ratings/movies', 'ratings')
    if (typeof ratings === 'string') return ratings
    return {
      history: history.items,
      ratings: ratings.items,
      whole: history.whole && ratings.whole,
    }
  })

/** Only the account itself reads what it dropped, and under no user. */
const DROPPED = '/hidden/dropped'
const SHOW_LISTS: Record<TraktShowList, readonly [path: string, key: string]> =
  {
    episodeHistory: ['/history/episodes', 'history-episodes'],
    showRatings: ['/ratings/shows', 'ratings-shows'],
    episodeRatings: ['/ratings/episodes', 'ratings-episodes'],
    showWatchlist: ['/watchlist/shows', 'watchlist-shows'],
    droppedShows: [DROPPED, 'dropped-shows'],
  }

/** Reads the films of a Trakt profile (#269): its history, its ratings and
 * its watchlist; and its Séries de TV (#515): the episode history, the show
 * and episode ratings, the show watchlist and, of her own account, the shows
 * she dropped (#4196), each page by page (#4779).
 * `user` is `me` with the Pessoa's `token` (her own account, private or
 * not), or a public username with the client id alone. A 404 is `missing`,
 * a 401 or 403 `private`; the rest is a `SourceFailure`. A list of the shows
 * that fails is left out, with its reason: the films still come. A list that
 * may lack an item is in `cut`. */
export const readTraktLists = (
  user: string,
  clientId: string,
  token: string | null,
) =>
  Effect.gen(function* () {
    const pages = traktPages(user, clientId, token)
    const history = yield* traktList(pages, '/history/movies', 'history')
    if (typeof history === 'string') return history
    const ratings = yield* traktList(pages, '/ratings/movies', 'ratings')
    if (typeof ratings === 'string') return ratings
    // A profile may hide its watchlist alone: then it has none here. From her
    // own account a refusal says nothing of what is in it.
    const orHidden = (answer: TraktListed | TraktReadFailure): TraktListed =>
      typeof answer === 'string' ? { items: [], whole: token === null } : answer
    const watchlist = orHidden(
      yield* traktList(pages, '/watchlist/movies', 'watchlist'),
    )
    const cut: TraktList[] = []
    if (!history.whole) cut.push('history')
    if (!ratings.whole) cut.push('ratings')
    if (!watchlist.whole) cut.push('watchlist')
    const shows: Partial<Record<TraktShowList, ReadonlyArray<unknown>>> = {}
    let showsFailed: string | null = null
    for (const key of TRAKT_SHOW_LISTS) {
      if (key === 'droppedShows' && token === null) continue
      const read = yield* Effect.result(traktList(pages, ...SHOW_LISTS[key]))
      if (Result.isFailure(read)) {
        if (read.failure.retryAfter !== undefined) return yield* read.failure
        yield* logServiceFailure('trakt', 'read', read.failure)
        showsFailed ??= read.failure.reason
        continue
      }
      const answer =
        key === 'showWatchlist' ? orHidden(read.success) : read.success
      if (typeof answer === 'string') {
        showsFailed ??= 'resposta sem a lista'
        continue
      }
      shows[key] = answer.items
      if (!answer.whole) cut.push(key)
    }
    return {
      history: history.items,
      ratings: ratings.items,
      watchlist: watchlist.items,
      shows,
      showsFailed,
      cut,
    } satisfies TraktLists
  })
