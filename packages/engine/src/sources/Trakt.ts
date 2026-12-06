import { createHash } from 'node:crypto'
import { Context, Effect } from 'effect'
import { field } from './json.ts'
import { Environment } from '../runtime/Environment.ts'
import { getJson, postJson, SourceFailure, Transport } from './Source.ts'

/** What the app answers when Trakt refused the Pessoa's refresh token
 * (`invalid_grant`): it dropped the grant, and she has to connect again. */
export const TRAKT_REVOKED: unique symbol = Symbol('Trakt grant revoked')

/** What she is told when Trakt refused her grant, on a read or a send. */
export const traktRevokedWarning = (name: string) =>
  `O Trakt de ${name} recusou a conexão; reconecte o Trakt para voltar a ler e enviar o histórico.`

/** The app supplies consented credentials from its server-only store: the
 * token, `null` without consent, or `TRAKT_REVOKED`. */
export interface TraktConnection {
  readonly clientId: string
  readonly accessToken: (
    person: string,
    signal: AbortSignal,
  ) => Promise<string | null | typeof TRAKT_REVOKED>
}

export const TraktAccess = Context.Reference<TraktConnection | null>(
  '@filmes/engine/sources/TraktAccess',
  { defaultValue: () => null },
)

const PROFILE = { folder: 'trakt', id: 'trakt', notFound: null }
const SKIPPED = Symbol('no Trakt consent')

const failure = (reason: string) =>
  new SourceFailure({ reason, transient: false })

/** What a send posts: films, episodes or both, as Trakt's sync takes them. */
export interface TraktItems {
  readonly movies?: ReadonlyArray<unknown>
  readonly episodes?: ReadonlyArray<unknown>
}

/** The IMDb ids in Trakt's `not_found.movies` and `not_found.episodes`, or
 * `null` when the answer has neither list. */
const notFound = (response: unknown): ReadonlyArray<string> | null => {
  const missing = field(response, 'not_found')
  const lists = [field(missing, 'movies'), field(missing, 'episodes')].filter(
    Array.isArray,
  )
  if (lists.length === 0) return null
  return lists.flat().flatMap((item: unknown) => {
    const imdb = field(field(item, 'ids'), 'imdb')
    return typeof imdb === 'string' ? [imdb] : []
  })
}

// Only the date is known. Noon UTC keeps the date in the app's time zone
// and gives a stable timestamp when Trakt deduplicates a retried POST.
export const traktTimestamp = (date: string) => `${date}T12:00:00.000Z`

/** Runs a send to Trakt after the write it follows: the warnings it
 * gathered, with `failed` added when Trakt failed, took too long or the
 * send broke. The write stays either way. */
export const guardTraktSend = <E, R>(
  failed: string,
  send: (warnings: string[]) => Effect.Effect<ReadonlyArray<string>, E, R>,
): Effect.Effect<ReadonlyArray<string>, never, R> => {
  const warnings: string[] = []
  return send(warnings).pipe(
    // Leave room for the write under the web proxy's timeout.
    Effect.timeoutOrElse({
      duration: '45 seconds',
      orElse: () => Effect.succeed([...warnings, failed]),
    }),
    // A bug, not Trakt: logged without the tokens or the request, and the
    // write still answers with the warning.
    Effect.catchDefect((defect) =>
      Effect.logError(
        'Trakt sync defect',
        defect instanceof Error ? `${defect.name}: ${defect.message}` : '',
      ).pipe(Effect.as([...warnings, failed])),
    ),
    Effect.orElseSucceed(() => [...warnings, failed]),
  )
}

/** Posts `body` to the Pessoa's Trakt. `null` when she has not consented,
 * `TRAKT_REVOKED` when her grant was refused; otherwise the titles Trakt did
 * not find, which are a gap in its data and not a failure: the rest was
 * written. */
export const writeTrakt = (
  kind: 'history' | 'ratings',
  body: TraktItems,
  connection: TraktConnection,
  person: string,
) =>
  Effect.gen(function* () {
    const transport = yield* Transport
    const { paths } = yield* Environment
    const tokenFor = Effect.tryPromise({
      try: (signal) => connection.accessToken(person, signal),
      catch: () => failure('não foi possível acessar a conexão com o Trakt'),
    })
    if (paths.recordings !== undefined) {
      const token = yield* tokenFor
      if (!token) return null
      if (token === TRAKT_REVOKED) return TRAKT_REVOKED
    }
    const path = `/sync/${kind}`
    const json = JSON.stringify(body)
    const hash = createHash('sha256').update(json).digest('hex').slice(0, 12)
    const response = yield* transport.answer(
      PROFILE,
      `post-${kind}-${hash}`,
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
    )
    if (response === SKIPPED) return null
    if (response === TRAKT_REVOKED) return TRAKT_REVOKED
    const missing = notFound(response)
    if (missing === null)
      return yield* failure('o Trakt respondeu sem a lista de não encontrados')
    return missing
  })

/** Films per page of the history; Trakt caps a page there. */
const PAGE = 1000
/** Pages read at most: 50,000 plays. */
const PAGES = 50

/** What reading a Trakt profile can meet: no such user, or a private one. */
type TraktReadFailure = 'missing' | 'private'

/** The lists of a Trakt profile, as the API gives them: the same items the
 * Raw Export's JSONs hold. */
interface TraktLists {
  readonly history: ReadonlyArray<unknown>
  readonly ratings: ReadonlyArray<unknown>
  readonly watchlist: ReadonlyArray<unknown>
}

/** The recordings' name of a profile: `me` (the connected account) or the
 * username, lower case. */
const recordingUser = (user: string) => user.toLowerCase()

/** Reads the films of a Trakt profile (#269): its whole history, page by
 * page, its ratings and its watchlist. `user` is `me` with the Pessoa's
 * `token` (her own account, private or not), or a public username with the
 * client id alone. A 404 is `missing`, a 401 or 403 `private`; the rest is
 * a `SourceFailure`. Recorded as `get-<user>-<list>[-<page>].json`. */
export const readTraktLists = (
  user: string,
  clientId: string,
  token: string | null,
) =>
  Effect.gen(function* () {
    const transport = yield* Transport
    const headers = {
      'trakt-api-key': clientId,
      'trakt-api-version': '2',
      ...(token !== null && { Authorization: `Bearer ${token}` }),
    }
    const base = `https://api.trakt.tv/users/${encodeURIComponent(user)}`
    const name = recordingUser(user)
    const list = (path: string, key: string) =>
      transport
        .answer(
          PROFILE,
          `get-${name}-${key}`,
          getJson(`${base}${path}`, headers),
        )
        .pipe(
          Effect.catchTag('SourceFailure', (failure) =>
            /^HTTP 40[13]$/.test(failure.reason)
              ? Effect.succeed('private' as const)
              : Effect.fail(failure),
          ),
        )
    const outcome = (
      answer: unknown,
    ): ReadonlyArray<unknown> | TraktReadFailure =>
      answer === 'private'
        ? 'private'
        : Array.isArray(answer)
          ? answer
          : 'missing'
    const history: unknown[] = []
    for (let page = 1; page <= PAGES; page++) {
      const answer = outcome(
        yield* list(
          `/history/movies?page=${page}&limit=${PAGE}`,
          `history-${page}`,
        ),
      )
      if (typeof answer === 'string') {
        if (page === 1) return answer
        break
      }
      history.push(...answer)
      if (answer.length < PAGE) break
    }
    const ratings = outcome(yield* list('/ratings/movies', 'ratings'))
    if (typeof ratings === 'string') return ratings
    const watchlist = outcome(yield* list('/watchlist/movies', 'watchlist'))
    return {
      history,
      ratings,
      // A profile may hide its watchlist alone: then it has none here.
      watchlist: typeof watchlist === 'string' ? [] : watchlist,
    } satisfies TraktLists
  })
