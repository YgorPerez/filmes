import { Clock, Duration, Effect } from 'effect'
import {
  ACCESS_REVOKED,
  type LiveService,
  type NumberBase,
  type ServiceChange,
  type ServiceConnection,
  type ServiceRead,
  type ServiceState,
  type ServiceTitle,
} from './connected-service.ts'
import { missed, simklPosts } from './simkl-posts.ts'
import { field, list } from './json.ts'
import {
  connectionFailure,
  Fetch,
  networkReason,
  SourceFailure,
} from './failure.ts'

// Simkl as a connected service (#4197), by its API with OAuth V2 (https://api.simkl.org/guides/sync). Its rules, which cost
// the whole app its access when broken:
//
// - `/sync/activities` before any list, always. The first read takes one kind after another, with every Episódio; from then
//   on, only what changed since, and only of what the activities say moved.
// - One request at a time, under ten a second, and 500 a day of hers on a free account, shared with her other apps.
// - Right before a write that takes a whole title out, the activities again: did anything move since the read it goes by?
// - No reading by a timer: who calls `read` does it because she opened the Finder, or asked.
//
// A removal is in no list of changes. The activities say that something left, and then her numbers there, all of them, say
// what. Nothing in an answer tells an adult title: whoever keeps the titles finds that out (`imports/service-match.ts`).

const API = 'https://api.simkl.com'
const APP_NAME = 'finder'
const APP_VERSION = '1.0'

export const SIMKL_NUMBERS = [
  'simkl',
  'imdb',
  'tmdb',
  'tvdb',
  'mal',
  'anilist',
  'anidb',
  'kitsu',
] as const satisfies readonly NumberBase[]

const KINDS = ['shows', 'movies', 'anime'] as const
type Kind = (typeof KINDS)[number]

/** The activities' name of each kind. */
const ACTIVITY = {
  shows: 'tv_shows',
  movies: 'movies',
  anime: 'anime',
} as const satisfies Record<Kind, string>

const LISTS = [
  'watching',
  'plantowatch',
  'hold',
  'completed',
  'dropped',
] as const

const listsOf = (kind: Kind) =>
  LISTS.filter(
    (of) => kind !== 'movies' || (of !== 'watching' && of !== 'hold'),
  )

/** `notinteresting` is what `dropped` was called for older apps. */
const STATES: Readonly<Record<string, ServiceState>> = {
  plantowatch: 'planned',
  watching: 'watching',
  hold: 'paused',
  completed: 'completed',
  dropped: 'left',
  notinteresting: 'left',
}

/** Every Episódio of every list, with its day: a finished show has none
 * without `include_all_episodes`. */
const EPISODES = { extended: 'full', episode_watched_at: 'yes' }
const EVERY = { ...EPISODES, include_all_episodes: 'yes' }
/** For a list too long for `EVERY`: the ones she marked one by one. */
const OWN = { ...EPISODES, include_all_episodes: 'original' }

// Asking

/** Between two requests: never ten in a second. */
const GAP_MS = 150
const RETRIES = 3
/** A second's limit clears in one. */
const BUSY = Duration.millis(1500)
const DOWN = Duration.seconds(2)
/** A refused app: every request of everybody would only make it longer. */
const APP_REFUSED_S = 3600
/** When the day's limit comes without its `Retry-After`. */
const DAY_LEFT_S = 3600
const DAY_SPENT = new Set(['user_limit_exceeded', 'app_limit_exceeded'])
const TOKEN_REFUSED = new Set(['user_token_failed', 'invalid_token'])

interface Answered {
  readonly status: number
  /** Its `error` word, which its documentation says to go by. */
  readonly error: string | null
  readonly retryAfter: number | null
  readonly body: unknown
}

const errorWord = (body: unknown) => {
  const word = field(body, 'error')
  return typeof word === 'string' && /^[a-z_]{1,40}$/i.test(word)
    ? word.toLowerCase()
    : null
}

const failed = ({ status, error }: Answered, retryAfter?: number) =>
  new SourceFailure({
    reason: `HTTP ${status}${error === null ? '' : ` ${error}`}`,
    transient: status === 429 || status >= 500,
    ...(retryAfter !== undefined && { retryAfter }),
  })

const tooMany = (failure: SourceFailure) =>
  failure.reason === 'HTTP 400 max_items'

const secondsOf = (header: string | null) => {
  const seconds = Number(header)
  return header !== null && Number.isFinite(seconds) && seconds > 0
    ? Math.ceil(seconds)
    : null
}

/** One request, whatever it answers; it fails when nobody does. */
const request = (url: string, token: string, payload?: unknown) =>
  Effect.gen(function* () {
    const fetch = yield* Fetch
    return yield* Effect.tryPromise({
      try: async (signal): Promise<Answered> => {
        const response = await fetch(url, {
          ...(payload !== undefined && {
            method: 'POST',
            body: JSON.stringify(payload),
          }),
          headers: {
            ...(payload !== undefined && {
              'Content-Type': 'application/json',
            }),
            Accept: 'application/json',
            Authorization: `Bearer ${token}`,
            'User-Agent': `${APP_NAME}/${APP_VERSION}`,
          },
          redirect: 'error',
          signal,
        })
        const text = await response.text()
        let body: unknown
        try {
          body = JSON.parse(text)
        } catch {
          // Its status says what happened; a good one is a failure below.
          body = undefined
        }
        return {
          status: response.status,
          error: errorWord(body),
          retryAfter: secondsOf(response.headers.get('retry-after')),
          body,
        }
      },
      catch: (error) =>
        new SourceFailure({ reason: networkReason(error), transient: true }),
    })
  }).pipe(
    // Her whole list is megabytes.
    Effect.timeoutOrElse({
      duration: '2 minutes',
      orElse: () =>
        Effect.fail(
          new SourceFailure({ reason: 'timed out', transient: true }),
        ),
    }),
  )

/** What a refusal means for the next try. */
type Next =
  | { readonly fail: SourceFailure; readonly forMs?: number }
  | { readonly again: Duration.Duration }

const nextOf = (answered: Answered, tries: number): Next => {
  const { status, error, retryAfter } = answered
  if (status === 412)
    return {
      fail: failed(answered, APP_REFUSED_S),
      forMs: APP_REFUSED_S * 1000,
    }
  if (
    status === 429 &&
    (retryAfter !== null || (error !== null && DAY_SPENT.has(error)))
  )
    return {
      fail: failed(answered, retryAfter ?? DAY_LEFT_S),
    }
  if (tries >= RETRIES) return { fail: failed(answered) }
  if (status === 429) return { again: BUSY }
  return status >= 500
    ? { again: Duration.times(DOWN, 2 ** (tries - 1)) }
    : { fail: failed(answered) }
}

type Token = Effect.Effect<string | null | typeof ACCESS_REVOKED, SourceFailure>

/** Her access ended while the list came. */
class AccessEnded {
  readonly _tag = 'AccessEnded'
  readonly access: null | typeof ACCESS_REVOKED
  constructor(access: null | typeof ACCESS_REVOKED) {
    this.access = access
  }
}

type Get = (
  path: string,
  query?: Readonly<Record<string, string>>,
) => Effect.Effect<unknown, SourceFailure | AccessEnded>

/** The requests of one read, one after another. */
const getter = (
  clientId: string,
  gapMs: number,
  tokenAfter: (refused?: string) => Token,
  appRefused: (forMs: number) => Effect.Effect<void>,
): Get => {
  let token: string | null = null
  let asked = false
  const renew = (refused?: string) =>
    Effect.gen(function* () {
      const access = yield* tokenAfter(refused)
      if (access === null || access === ACCESS_REVOKED)
        return yield* Effect.fail(new AccessEnded(access))
      token = access
      return access
    })
  return (path, query = {}) =>
    Effect.gen(function* () {
      const url = `${API}${path}?${new URLSearchParams({
        ...query,
        client_id: clientId,
        'app-name': APP_NAME,
        'app-version': APP_VERSION,
      })}`
      let renewed = false
      for (let tries = 1; ; tries++) {
        if (asked) yield* Effect.sleep(Duration.millis(gapMs))
        asked = true
        const bearer = token ?? (yield* renew())
        const answered = yield* Effect.catchTag(
          request(url, bearer),
          'SourceFailure',
          (failure) =>
            tries < RETRIES ? Effect.succeed(null) : Effect.fail(failure),
        )
        if (answered === null) {
          yield* Effect.sleep(Duration.times(DOWN, 2 ** (tries - 1)))
          continue
        }
        const { status, error, body } = answered
        if (status < 400) {
          if (validAnswer(path, query, body)) return body
          return yield* new SourceFailure({
            reason:
              body === undefined
                ? 'resposta não é JSON'
                : `HTTP ${status} invalid_response`,
            transient: false,
          })
        }
        // It ended early: revoked there, or renewed by the other process.
        if (status === 401 && !renewed && TOKEN_REFUSED.has(error ?? '')) {
          renewed = true
          yield* renew(bearer)
          continue
        }
        const next = nextOf(answered, tries)
        if ('fail' in next) {
          if (next.forMs !== undefined) yield* appRefused(next.forMs)
          return yield* next.fail
        }
        yield* Effect.sleep(next.again)
      }
    })
}

// Reading an item

/** An instant as it is; null for none, one that does not read, and Simkl's
 * "I don't remember when", the first second of 1970. */
const instantOf = (value: unknown) => {
  if (typeof value !== 'string') return null
  const at = Date.parse(value)
  return Number.isNaN(at) || at < 86_400_000 ? null : value
}

const textOf = (value: unknown) =>
  typeof value === 'string' && value !== '' ? value : undefined

const titleOf = (
  item: unknown,
  kind: Kind,
  backup = false,
): ServiceTitle | null => {
  const own = field(item, 'show') ?? field(item, 'movie')
  const theirs = field(own, 'ids')
  const ids = Object.fromEntries(
    SIMKL_NUMBERS.flatMap((base) => {
      const id = field(theirs, base)
      // An empty number would make one series of all that lack it.
      return (typeof id === 'number' || typeof id === 'string') &&
        !/^[\s0]*$/.test(String(id))
        ? [[base, String(id)]]
        : []
    }),
  )
  if (!backup && ids['simkl'] === undefined) return null
  const name = textOf(field(own, 'title'))
  const slug = textOf(field(theirs, 'slug'))
  const year = field(own, 'year')
  return {
    kind:
      kind === 'movies' || field(item, 'anime_type') === 'movie'
        ? 'film'
        : 'show',
    ids,
    ...(kind === 'anime' && { anime: true }),
    ...(name !== undefined && { name }),
    ...(slug !== undefined && { slug }),
    ...(typeof year === 'number' && Number.isSafeInteger(year) && { year }),
  }
}

interface Watch {
  readonly season: number
  readonly number: number
  readonly at: string | null
}

const watchesOf = (item: unknown): readonly Watch[] =>
  list(field(item, 'seasons')).flatMap((of) => {
    const season = field(of, 'number')
    return typeof season !== 'number' || !Number.isSafeInteger(season)
      ? []
      : list(field(of, 'episodes')).flatMap((episode) => {
          const number = field(episode, 'number')
          return typeof number === 'number' && Number.isSafeInteger(number)
            ? [{ season, number, at: instantOf(field(episode, 'watched_at')) }]
            : []
        })
  })

/** The watches with the days that are true. A show she marked as finished in
 * one go has no days: Simkl gives each Episódio the last one's. */
const datedWatches = (item: unknown): readonly Watch[] => {
  const watches = watchesOf(item)
  const last = instantOf(field(item, 'last_watched_at'))
  const filled =
    watches.length > 1 &&
    field(item, 'status') === 'completed' &&
    watches.every(({ at }) => at === last)
  return filled ? watches.map((watch) => ({ ...watch, at: null })) : watches
}

const ratedOf = (title: ServiceTitle, item: unknown): ServiceChange[] => {
  const rating = field(item, 'user_rating')
  return typeof rating === 'number' &&
    Number.isInteger(rating) &&
    rating >= 1 &&
    rating <= 10
    ? [
        {
          change: 'rated',
          title,
          rating,
          at: instantOf(field(item, 'user_rated_at')),
        },
      ]
    : []
}

/** An item of her lists, whole. */
const changesOf = (title: ServiceTitle, item: unknown): ServiceChange[] => {
  const added = instantOf(field(item, 'added_to_watchlist_at'))
  const last = instantOf(field(item, 'last_watched_at'))
  const status = field(item, 'status')
  const state =
    typeof status === 'string' && Object.hasOwn(STATES, status)
      ? STATES[status]
      : undefined
  const watches: ServiceChange[] =
    title.kind === 'film'
      ? state === 'completed'
        ? [{ change: 'watched', title, at: last }]
        : []
      : datedWatches(item).map(({ season, number, at }) => ({
          change: 'watched',
          title: { ...title, season, number },
          at,
        }))
  return [
    ...watches,
    ...ratedOf(title, item),
    ...(state === undefined
      ? []
      : [
          {
            change: 'state' as const,
            title,
            state,
            // It does not say when a title changed list.
            at: state === 'planned' ? added : (last ?? added),
          },
        ]),
  ]
}

/** A backup and a live read describe the same series. Older exports may
 * identify one by another site's number alone. */
export const simklShowChanges = (item: unknown, anime: boolean) => {
  const title = titleOf(item, anime ? 'anime' : 'shows', true)
  return title?.kind === 'show' ? changesOf(title, item) : []
}

type Items = readonly (readonly [title: ServiceTitle, item: unknown])[]

/** The items of an answer. A rewatch repeats its title and is left out. */
const itemsOf = (body: unknown): Items =>
  KINDS.flatMap((kind) =>
    list(field(body, kind)).flatMap((item) => {
      const title = titleOf(item, kind)
      return title === null || field(item, 'is_rewatch') === true
        ? []
        : [[title, item] as const]
    }),
  )

// The legacy name replaces dropped only when the key itself is missing.
// An explicit null means this bucket has never changed.
const instantIn = (activities: unknown, kind: Kind, of: string) => {
  const block = field(activities, ACTIVITY[kind])
  const stamp = field(block, of)
  return stamp === undefined && of === 'dropped'
    ? field(block, 'notinteresting')
    : stamp
}

const bucketsOf = (kind: Kind) => [
  ...listsOf(kind),
  'rated_at',
  'removed_from_list',
]

// A delta may omit unchanged kinds. Deletions use a full ID list, so an
// absent kind must never stand in for an explicitly empty one.
const validAnswer = (
  path: string,
  query: Readonly<Record<string, string>>,
  body: unknown,
) => {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return false
  if (path === '/users/settings') return true
  if (path === '/sync/activities') {
    const stamp = (value: unknown) =>
      value === null || instantOf(value) !== null
    return (
      stamp(field(body, 'all')) &&
      KINDS.every((kind) =>
        bucketsOf(kind).every((key) => stamp(instantIn(body, kind, key))),
      )
    )
  }
  const requested = path.split('/')[3]
  if (query['extended'] === 'simkl_ids_only') {
    const required = requested ? [requested] : KINDS
    if (!required.every((kind) => Object.hasOwn(body, kind))) return false
  }
  return Object.keys(body).every((key) => {
    const kind = KINDS.find((k) => k === key)
    const rows = field(body, key)
    if (!kind || (requested && requested !== key) || !Array.isArray(rows))
      return false
    return rows.every((item: unknown) => {
      const title = titleOf(item, kind)
      if (!title || !/^[1-9]\d*$/.test(title.ids.simkl ?? '')) return false
      if (query['extended'] === 'simkl_ids_only') return true
      const rating = field(item, 'user_rating')
      if (rating != null && !ratedOf(title, item).length) return false
      if (path.startsWith('/sync/ratings')) return rating !== undefined
      if (!Object.hasOwn(STATES, String(field(item, 'status')))) return false
      const seasons = field(item, 'seasons')
      return (
        seasons === undefined ||
        (Array.isArray(seasons) &&
          seasons.every((season: unknown) => {
            const episodes = field(season, 'episodes')
            return (
              Number.isInteger(field(season, 'number')) &&
              Array.isArray(episodes) &&
              episodes.every((episode: unknown) =>
                Number.isInteger(field(episode, 'number')),
              )
            )
          }))
      )
    })
  })
}

// The lists

interface Pulled {
  readonly changes: readonly ServiceChange[]
  readonly complete: readonly ServiceTitle[]
}

const joined = (pulled: readonly Pulled[]): Pulled => ({
  changes: pulled.flatMap(({ changes }) => changes),
  complete: pulled.flatMap(({ complete }) => complete),
})

const pull = (
  get: Get,
  path: string,
  query: Readonly<Record<string, string>>,
  complete = true,
) =>
  Effect.map(get(path, query), (body): Pulled => {
    const items = itemsOf(body)
    return {
      changes: items.flatMap(([title, item]) => changesOf(title, item)),
      complete: complete
        ? items.flatMap(([title, item]) => {
            // On leaving "completed" Simkl may omit the undated episodes it filled in.
            const count = field(item, 'watched_episodes_count')
            return title.kind === 'film' ||
              (typeof count === 'number' && watchesOf(item).length >= count)
              ? [title]
              : []
          })
        : [],
    }
  })

/** One kind, split by list when it does not fit in an answer, and at last
 * with only the Episódios she marked one by one. */
const pullKind = (
  get: Get,
  kind: Kind,
  since: Readonly<Record<string, string>>,
) => {
  const path = `/sync/all-items/${kind}`
  return pull(get, path, { ...EVERY, ...since }).pipe(
    Effect.catchIf(
      (error) => error._tag === 'SourceFailure' && tooMany(error),
      () =>
        Effect.map(
          Effect.forEach(listsOf(kind), (of) =>
            pull(get, `${path}/${of}`, { ...EVERY, ...since }).pipe(
              Effect.catchIf(
                (error) => error._tag === 'SourceFailure' && tooMany(error),
                () => pull(get, `${path}/${of}`, { ...OWN, ...since }, false),
              ),
            ),
          ),
          joined,
        ),
    ),
  )
}

const pullKinds = (
  get: Get,
  kinds: readonly Kind[],
  since: Readonly<Record<string, string>> = {},
) =>
  Effect.map(
    Effect.forEach(kinds, (kind) => pullKind(get, kind, since)),
    joined,
  )

/** The items as a rating changed them, and nothing else: a rating is in no
 * list of changes, and its removal is one with none. */
const ratings = (get: Get, kinds: readonly Kind[], since: string) =>
  Effect.map(
    get(`/sync/ratings${kinds.length === 1 ? `/${kinds[0]}` : ''}`, {
      date_from: since,
    }),
    (body) =>
      itemsOf(body).flatMap(([title, item]): ServiceChange[] => {
        const rated = ratedOf(title, item)
        return rated.length > 0 ? rated : [{ change: 'unrated', title }]
      }),
  )

/** What the next read needs of the activities. */
const cursorOf = (activities: unknown) =>
  JSON.stringify({
    all: field(activities, 'all') ?? null,
    ...Object.fromEntries(
      KINDS.map((kind) => [
        ACTIVITY[kind],
        Object.fromEntries(
          bucketsOf(kind).map((of) => [of, instantIn(activities, kind, of)]),
        ),
      ]),
    ),
  })

const savedOf = (cursor: string | null): unknown => {
  if (cursor === null) return null
  try {
    return JSON.parse(cursor)
  } catch {
    // Not one of ours: the whole list comes again.
    return null
  }
}

const readList = (get: Get, before: string | null) =>
  Effect.gen(function* () {
    // Before the lists: what she changes while they come is newer than this.
    const activities = yield* get('/sync/activities')
    const cursor = cursorOf(activities)
    const all = field(activities, 'all')
    const saved = savedOf(before)
    const since = field(saved, 'all')
    if (typeof since !== 'string') {
      // Nothing was ever there.
      if (typeof all !== 'string')
        return { changes: [], cursor, whole: true } satisfies ServiceRead
      const pulled = yield* pullKinds(get, KINDS)
      return { ...pulled, cursor, whole: true } satisfies ServiceRead
    }
    if (since === all)
      return { changes: [], cursor, whole: false } satisfies ServiceRead

    const moved = (...of: readonly string[]) =>
      KINDS.filter((kind) =>
        of.some(
          (one) =>
            bucketsOf(kind).includes(one) &&
            instantIn(activities, kind, one) !== instantIn(saved, kind, one),
        ),
      )
    const listed = moved(...LISTS)
    const rated = moved('rated_at')
    const from = { date_from: since }
    const pulled =
      listed.length === 0
        ? joined([])
        : listed.length === 1
          ? yield* pullKinds(get, listed, from)
          : yield* pull(get, '/sync/all-items', { ...EVERY, ...from }).pipe(
              Effect.catchIf(
                (error) => error._tag === 'SourceFailure' && tooMany(error),
                () => pullKinds(get, listed, from),
              ),
            )
    const changed = rated.length === 0 ? [] : yield* ratings(get, rated, since)
    const left =
      moved('removed_from_list').length === 0
        ? null
        : itemsOf(yield* get('/sync/all-items', { extended: 'simkl_ids_only' }))
    return {
      changes: [...pulled.changes, ...changed],
      complete: pulled.complete,
      cursor,
      whole: false,
      ...(left !== null && {
        listed: left.map(([title]) => title.ids.simkl!),
      }),
    } satisfies ServiceRead
  })

/** Simkl, over the connection the app keeps. `gapMs` is for a test, whose
 * Simkl has no limit. */
export const simklService = (
  connection: ServiceConnection,
  gapMs = GAP_MS,
): LiveService => {
  /** Until when nobody asks, once Simkl refuses the app itself. */
  let refusedUntil = 0
  let nextPost = 0
  const tokenOf = (person: string, lease?: string) => (refused?: string) =>
    Effect.tryPromise({
      try: (signal) => connection.accessToken(person, signal, refused, lease),
      catch: (error) =>
        new SourceFailure({
          reason: connectionFailure(error),
          transient: false,
        }),
    })
  /** Asks as her, unless Simkl refuses the app itself. */
  const asking = Effect.fnUntraced(
    function* <A>(
      person: string,
      lease: string | undefined,
      ask: (get: Get) => Effect.Effect<A, SourceFailure | AccessEnded>,
    ) {
      const now = yield* Clock.currentTimeMillis
      if (now < refusedUntil)
        return yield* new SourceFailure({
          reason: 'HTTP 412 client_id_failed',
          transient: false,
          retryAfter: Math.ceil((refusedUntil - now) / 1000),
        })
      const get = getter(
        connection.clientId,
        gapMs,
        tokenOf(person, lease),
        (forMs) =>
          Effect.gen(function* () {
            refusedUntil = (yield* Clock.currentTimeMillis) + forMs
            yield* Effect.logError(
              'connected service simkl: the app itself was refused (HTTP 412): check FILMES_SIMKL_CLIENT_ID and the app at simkl.com; nobody reads for an hour',
            )
          }),
      )
      return yield* ask(get)
    },
    Effect.catchTag('AccessEnded', ({ access }) => Effect.succeed(access)),
  )
  return {
    id: 'simkl',
    name: 'Simkl',
    numbers: SIMKL_NUMBERS,
    scale: { max: 10, step: 1 },
    connection,
    oneEntry: true,
    account: (person, lease) =>
      Effect.gen(function* () {
        const get = getter(
          connection.clientId,
          gapMs,
          tokenOf(person, lease),
          () => Effect.void,
        )
        const id = field(field(yield* get('/users/settings'), 'account'), 'id')
        return { id: typeof id === 'number' ? String(id) : null }
      }).pipe(
        Effect.catchTag('AccessEnded', ({ access }) => Effect.succeed(access)),
      ),
    page: ({ kind, anime, ids, slug }) =>
      ids.simkl === undefined
        ? null
        : `https://simkl.com/${anime ? 'anime' : kind === 'film' ? 'movies' : 'tv'}/${ids.simkl}/${slug ?? ''}`,
    read: (person, cursor, lease) =>
      asking(person, lease, (get) => readList(get, cursor)),
    cursor: (person, lease) =>
      asking(person, lease, (get) =>
        Effect.map(get('/sync/activities'), (activities) => ({
          cursor: cursorOf(activities),
        })),
      ),
    write: (person, changes, lease) =>
      Effect.gen(function* () {
        const { writeToken } = connection
        if (!writeToken) return null
        const { posts, leftOut } = simklPosts(changes)
        for (const post of posts) {
          const now = yield* Clock.currentTimeMillis
          if (now < refusedUntil)
            return yield* new SourceFailure({
              reason: 'HTTP 412 client_id_failed',
              transient: false,
              retryAfter: Math.ceil((refusedUntil - now) / 1000),
            })
          const slot = Math.max(now, nextPost)
          nextPost = slot + (gapMs === 0 ? 0 : 1050)
          if (slot > now) yield* Effect.sleep(Duration.millis(slot - now))
          const token = yield* Effect.tryPromise({
            try: (signal) => writeToken(person, signal, undefined, lease),
            catch: (error) =>
              new SourceFailure({
                reason: connectionFailure(error),
                transient: false,
              }),
          })
          if (token === null || token === ACCESS_REVOKED) return token
          const query = new URLSearchParams({
            client_id: connection.clientId,
            'app-name': APP_NAME,
            'app-version': APP_VERSION,
          })
          const answer = yield* request(
            API + '/sync/' + post.path + '?' + query.toString(),
            token,
            post.body,
          )
          if (answer.status >= 400) {
            const locked =
              answer.status === 400 && answer.error === 'rate_limit'
            const delay = locked
              ? Math.max(answer.retryAfter ?? 0, 20)
              : (answer.retryAfter ??
                (answer.status === 412
                  ? APP_REFUSED_S
                  : answer.status === 429
                    ? DAY_LEFT_S
                    : undefined))
            if (answer.status === 412)
              refusedUntil =
                (yield* Clock.currentTimeMillis) + APP_REFUSED_S * 1000
            return yield* failed(answer, delay)
          }
          const without = missed(answer.body, post.changes)
          if (!without)
            return yield* new SourceFailure({
              reason: 'HTTP ' + answer.status + ' invalid_response',
              transient: false,
            })
          leftOut.push(...without)
        }
        return { leftOut }
      }),
  }
}
