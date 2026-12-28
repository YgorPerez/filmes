import { Clock, Duration, Effect } from 'effect'
import { ACCESS_REVOKED, type ServiceConnection } from './connected-service.ts'
import type { AniListGate } from './anilist-gate.ts'
import { field, list } from './json.ts'
import { connectionFailure, Fetch, SourceFailure } from './Source.ts'

// One question to AniList's GraphQL as a Pessoa (#4198), in the turn the gate gives it. An answer may carry `errors` with
// HTTP 200, so whoever asks gets them too, and a question without every answer is a failure.

const API = 'https://graphql.anilist.co'
const RETRIES = 3
const DOWN = Duration.seconds(2)
/** When it is too many without its `Retry-After`: its own timeout. */
const TOO_MANY_S = 60
/** The API is off, or refuses this server. Asking on would only make it longer. */
const REFUSED_S = 3600

/** Her access ended. */
export class AccessEnded {
  readonly _tag = 'AccessEnded'
  readonly access: null | typeof ACCESS_REVOKED
  constructor(access: null | typeof ACCESS_REVOKED) {
    this.access = access
  }
}

export interface Answer {
  readonly data: unknown
  readonly errors: readonly unknown[]
}

export type Ask = (
  query: string,
  variables?: Readonly<Record<string, unknown>>,
  /** How many times it is asked while AniList answers with an error of its own. */
  most?: number,
) => Effect.Effect<Answer, SourceFailure | AccessEnded>

interface Answered extends Answer {
  readonly status: number
  readonly retryAfter: number | null
  /** The minute is spent: when it starts again, in milliseconds. */
  readonly spentUntil: number | null
}

const numberIn = (headers: Headers, name: string) => {
  const text = headers.get(name)
  const value = Number(text)
  return text !== null && Number.isFinite(value) ? value : null
}

const request = (token: string, body: string) =>
  Effect.gen(function* () {
    const fetch = yield* Fetch
    return yield* Effect.tryPromise({
      try: async (signal): Promise<Answered> => {
        const response = await fetch(API, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            Authorization: `Bearer ${token}`,
            'User-Agent': 'finder/1.0',
          },
          body,
          redirect: 'error',
          signal,
        })
        const text = await response.text()
        let answer: unknown
        try {
          answer = JSON.parse(text)
        } catch {
          // Its status says what happened; a good one is a failure below.
          answer = undefined
        }
        const retryAfter = numberIn(response.headers, 'retry-after')
        const reset = numberIn(response.headers, 'x-ratelimit-reset')
        return {
          status: response.status,
          data: field(answer, 'data'),
          errors: list(field(answer, 'errors')),
          retryAfter:
            retryAfter !== null && retryAfter > 0
              ? Math.ceil(retryAfter)
              : null,
          spentUntil:
            numberIn(response.headers, 'x-ratelimit-remaining') === 0
              ? (reset ?? 0) * 1000
              : null,
        }
      },
      catch: (error) =>
        new SourceFailure({
          reason: connectionFailure(error),
          transient: true,
        }),
    })
  }).pipe(
    Effect.timeoutOrElse({
      duration: '1 minute',
      orElse: () =>
        Effect.fail(
          new SourceFailure({ reason: 'timed out', transient: true }),
        ),
    }),
  )

const said = (errors: readonly unknown[], status: number) =>
  errors.some((error) => field(error, 'status') === status)

/** AniList's one word for a token that ended or was taken back, with HTTP 400. */
const isRefusedToken = ({ status, errors }: Answered) =>
  status === 401 ||
  errors.some((error) =>
    /^invalid token/i.test(String(field(error, 'message'))),
  )

export const accessOf = Effect.fnUntraced(function* (
  connection: ServiceConnection,
  person: string,
  lease?: string,
  refused?: string,
) {
  const access = yield* Effect.tryPromise({
    try: (signal) => connection.accessToken(person, signal, refused, lease),
    catch: (error) =>
      new SourceFailure({
        reason: connectionFailure(error),
        transient: false,
      }),
  })
  return access === null || access === ACCESS_REVOKED
    ? yield* Effect.fail(new AccessEnded(access))
    : access
})

export const asker = (
  gate: AniListGate,
  connection: ServiceConnection,
  person: string,
  lease: string | undefined,
): Ask => {
  return (query, variables = {}, most = RETRIES) =>
    Effect.gen(function* () {
      const body = JSON.stringify({ query, variables })
      let refused: string | undefined
      for (let tries = 1; ; tries++) {
        yield* gate.turn
        // She may have disconnected while it waited.
        const token = yield* accessOf(connection, person, lease, refused)
        const answered = yield* Effect.catchTag(
          request(token, body),
          'SourceFailure',
          (failure) =>
            tries < RETRIES ? Effect.succeed(null) : Effect.fail(failure),
        )
        if (answered === null) {
          yield* Effect.sleep(Duration.times(DOWN, 2 ** (tries - 1)))
          continue
        }
        const { status, data, errors, retryAfter, spentUntil } = answered
        const now = yield* Clock.currentTimeMillis
        if (status === 429 || said(errors, 429)) {
          const seconds = retryAfter ?? TOO_MANY_S
          gate.close(now, seconds, 'HTTP 429')
          if (tries < RETRIES) continue
          return yield* new SourceFailure({
            reason: 'HTTP 429',
            transient: true,
            retryAfter: seconds,
          })
        }
        if (spentUntil !== null)
          gate.close(
            now,
            spentUntil > now
              ? Math.min(TOO_MANY_S, Math.ceil((spentUntil - now) / 1000))
              : TOO_MANY_S,
            'HTTP 429',
          )
        if (isRefusedToken(answered)) {
          if (refused !== undefined)
            return yield* new SourceFailure({
              reason: `HTTP ${status} invalid_token`,
              transient: false,
            })
          refused = token
          continue
        }
        if (status === 403 || said(errors, 403)) {
          const seconds = retryAfter ?? REFUSED_S
          gate.close(now, seconds, 'HTTP 403')
          return yield* new SourceFailure({
            reason: 'HTTP 403',
            transient: false,
            retryAfter: seconds,
          })
        }
        if (status >= 500 && tries < most) {
          yield* Effect.sleep(Duration.times(DOWN, 2 ** (tries - 1)))
          continue
        }
        // One of several mutations refused comes with the others done.
        if (data !== null && data !== undefined && status < 500)
          return { data, errors }
        return yield* new SourceFailure({
          reason:
            status < 400
              ? `HTTP ${status} invalid_response`
              : `HTTP ${status}${errors.length > 0 ? ' graphql' : ''}`,
          transient: status >= 500,
        })
      }
    })
}
