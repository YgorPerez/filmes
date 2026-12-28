import { Clock, Duration, Effect } from 'effect'
import {
  ACCESS_REVOKED,
  type EntryFields,
  type EntryWrites,
  type LiveService,
  type ServiceConnection,
  type ServiceState,
} from './connected-service.ts'
import { field } from './json.ts'
import {
  connectionFailure,
  Fetch,
  networkReason,
  SourceFailure,
} from './failure.ts'

// MyAnimeList as a connected service (#4199, https://myanimelist.net/apiconfig/references/api/v2), which the Finder only writes
// to. Its agreement (3(c), https://myanimelist.net/static/apiagreement.html) keeps what users have there off our server, so:
//
// - The only requests are a PATCH and a DELETE of one entry of her list. There is no read here, not even to check a write.
// - A good answer carries the entry: its body is dropped unread. Of a refusal only the status and the `error` word are used.
//
// What goes, and what is known to be there, is `imports/mal-send.ts`'s. The documented fields of a write have no dates, so none
// goes.

const API = 'https://api.myanimelist.net/v2'

const STATUS = {
  planned: 'plan_to_watch',
  watching: 'watching',
  paused: 'on_hold',
  left: 'dropped',
  completed: 'completed',
} as const satisfies Record<ServiceState, string>

/** MyAnimeList publishes no limit; this is what its other clients keep. */
const GAP_MS = 1000
const RETRIES = 3
const DOWN = Duration.seconds(2)
const BUSY_S = 60
/** A 403 is of the Finder's server, not of her: nobody asks for a while. */
const BLOCKED_S = 3600

const formOf = ({ status, progress, score }: EntryFields) =>
  new URLSearchParams({
    ...(status !== undefined && { status: STATUS[status] }),
    ...(progress !== undefined && { num_watched_episodes: String(progress) }),
    ...(score !== undefined && { score: String(score) }),
  }).toString()

interface Answered {
  readonly status: number
  readonly error: string | null
  readonly retryAfter: string | null
}

const errorWord = async (response: Response) => {
  try {
    const word = field(JSON.parse(await response.text()), 'error')
    return typeof word === 'string' && /^[a-z_]{1,40}$/.test(word) ? word : null
  } catch {
    // A page instead of JSON: the status alone says what happened.
    return null
  }
}

/** Drops what a good answer carries. */
const dropped = async (response: Response) => {
  try {
    await response.body?.cancel()
  } catch {
    // The write is there whatever becomes of its answer's body.
  }
  return null
}

const request = (
  method: 'PATCH' | 'DELETE',
  id: number,
  token: string,
  body?: string,
) =>
  Effect.gen(function* () {
    const fetch = yield* Fetch
    return yield* Effect.tryPromise({
      try: async (signal): Promise<Answered> => {
        const response = await fetch(`${API}/anime/${id}/my_list_status`, {
          method,
          headers: {
            Accept: 'application/json',
            Authorization: `Bearer ${token}`,
            'User-Agent': 'finder/1.0',
            ...(body !== undefined && {
              'Content-Type': 'application/x-www-form-urlencoded',
            }),
          },
          ...(body !== undefined && { body }),
          redirect: 'error',
          signal,
        })
        return {
          status: response.status,
          error: await (response.ok ? dropped : errorWord)(response),
          retryAfter: response.headers.get('retry-after'),
        }
      },
      catch: (error) =>
        new SourceFailure({ reason: networkReason(error), transient: true }),
    })
  }).pipe(
    Effect.timeoutOrElse({
      duration: '30 seconds',
      orElse: () =>
        Effect.fail(
          new SourceFailure({ reason: 'timed out', transient: true }),
        ),
    }),
  )

/** The seconds a refusal asks for, in seconds or as a date. */
const secondsOf = (header: string | null, now: number) => {
  if (header === null) return BUSY_S
  const seconds = /^\d+$/.test(header)
    ? Number(header)
    : Math.ceil((Date.parse(header) - now) / 1000)
  return Number.isSafeInteger(seconds) && seconds > 0 ? seconds : BUSY_S
}

const failed = ({ status, error }: Answered, retryAfter?: number) =>
  new SourceFailure({
    reason: `HTTP ${status}${error === null ? '' : ` ${error}`}`,
    transient: status === 429 || status >= 500,
    ...(retryAfter !== undefined && { retryAfter }),
  })

/** MyAnimeList, over the connection the app keeps. `gapMs` is for a test. */
export const malService = (
  connection: ServiceConnection,
  gapMs = GAP_MS,
): LiveService => {
  let nextAt = 0
  let blockedUntil = 0
  const tokenOf = (person: string, lease?: string, refused?: string) =>
    Effect.tryPromise({
      try: (signal) => connection.accessToken(person, signal, refused, lease),
      catch: (error) =>
        new SourceFailure({
          reason: connectionFailure(error),
          transient: false,
        }),
    })
  /** One request at a time and a second apart, whoever they are for. */
  const turn = Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis
    if (now < blockedUntil)
      return yield* new SourceFailure({
        reason: 'HTTP 403',
        transient: false,
        retryAfter: Math.ceil((blockedUntil - now) / 1000),
      })
    const slot = Math.max(now, nextAt)
    nextAt = slot + gapMs
    if (slot > now) yield* Effect.sleep(Duration.millis(slot - now))
  })
  const send = Effect.fnUntraced(function* (
    person: string,
    method: 'PATCH' | 'DELETE',
    id: number,
    body: string | undefined,
    lease: string | undefined,
  ) {
    let token = yield* tokenOf(person, lease)
    let renewed = false
    for (let tries = 1; ; tries++) {
      if (token === null || token === ACCESS_REVOKED) return token
      yield* turn
      const answered = yield* request(method, id, token, body).pipe(
        Effect.catch((failure) =>
          tries < RETRIES ? Effect.succeed(null) : Effect.fail(failure),
        ),
      )
      if (answered === null || (answered.status >= 500 && tries < RETRIES)) {
        yield* Effect.sleep(Duration.times(DOWN, gapMs === 0 ? 0 : tries))
        continue
      }
      const { status } = answered
      if (status < 300) return 'done' as const
      // Not there: what a removal is for.
      if (status === 404 && method === 'DELETE') return 'done' as const
      // It does not know the title, or takes no entry of it.
      if (status === 404 || status === 400) return 'refused' as const
      if (status === 401 && !renewed) {
        renewed = true
        token = yield* tokenOf(person, lease, token)
        continue
      }
      const now = yield* Clock.currentTimeMillis
      if (status === 429)
        return yield* failed(answered, secondsOf(answered.retryAfter, now))
      if (status === 403) {
        blockedUntil = now + BLOCKED_S * 1000
        yield* Effect.logError(
          'connected service myanimelist: refused with HTTP 403: check whether this server or the app is blocked there; nobody sends for an hour',
        )
        return yield* failed(answered, BLOCKED_S)
      }
      return yield* failed(answered)
    }
  })
  const entries: EntryWrites = {
    put: (person, id, fields, lease) =>
      send(person, 'PATCH', id, formOf(fields), lease),
    remove: (person, id, lease) => send(person, 'DELETE', id, undefined, lease),
  }
  return {
    id: 'myanimelist',
    name: 'MyAnimeList',
    numbers: ['mal'],
    scale: { max: 10, step: 1 },
    connection,
    page: ({ ids }) =>
      ids.mal === undefined ? null : `https://myanimelist.net/anime/${ids.mal}`,
    read: null,
    entries,
    // Nothing goes there change by change.
    write: (_person, changes) => Effect.succeed({ leftOut: changes }),
  }
}
