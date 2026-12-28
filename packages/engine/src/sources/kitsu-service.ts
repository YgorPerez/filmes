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
import {
  adds,
  isKitsu,
  KITSU_STATUS,
  planOf,
  seenOf,
  tenOf,
  type KitsuAnime,
  type KitsuAttributes,
  type KitsuEntry,
  type KitsuPlan,
  type KitsuStatus,
} from './kitsu-writes.ts'
import { field, list } from './json.ts'
import {
  connectionFailure,
  Fetch,
  networkReason,
  SourceFailure,
} from './Source.ts'

// Kitsu as a connected service (#4200), by its JSON:API and its server's source (hummingbird-me/kitsu-server). What sets it
// apart:
//
// - One entry for each anime, which is a part of a show here, with a count of episodes and no day for each one.
// - A deletion is told nowhere: only the number of entries says that one left, and then her whole list says which.
// - The save date of an entry moves with anything in it. It dates a state and a score, and is no proof that they changed.
// - It says which titles are adult. Those stop here: nobody after this file hears of them.

const API = 'https://kitsu.app/api/edge'
const JSON_API = 'application/vnd.api+json'

export const KITSU_NUMBERS = [
  'kitsu',
  'mal',
  'anilist',
  'anidb',
] as const satisfies readonly NumberBase[]

/** Its name for each site, in a mapping. */
const SITES: Readonly<Record<string, NumberBase>> = {
  'myanimelist/anime': 'mal',
  'anilist/anime': 'anilist',
  anidb: 'anidb',
}

const STATES = Object.fromEntries(
  Object.entries(KITSU_STATUS).map(([state, status]) => [status, state]),
) as Readonly<Record<KitsuStatus, ServiceState>>

// Asking

/** No limit is written anywhere. Mihon, which its users have on their phones,
 * keeps to 8 requests in 15 seconds for each. */
const AT_ONCE = 8
const WINDOW_MS = 15_000
const RETRIES = 3
const DOWN = Duration.seconds(2)
/** When it asks for a pause and does not say how long. */
const PAUSE_S = 60
/** Her whole list, with every pause. */
const READ_LIMIT = Duration.minutes(4)
/** The lease of a sync is of six minutes, and this is a part of it. What does
 * not go now is found by the next read, and goes then. */
const WRITE_MS = 3 * 60_000

/** Rows in a page of her list, which come with their titles. */
const PAGE = 200
/** Its own limit for a page of titles. */
const ANIME_PAGE = 20
/** Entries looked up or deleted by number at once. */
const NUMBERS_AT_ONCE = 100
/** No title is this long: a larger count is not one. */
const MOST_EPISODES = 20_000

interface Answered {
  readonly status: number
  readonly retryAfter: number | null
  readonly body: unknown
}

const invalid = (status = 200) =>
  new SourceFailure({
    reason: `HTTP ${status} invalid_response`,
    transient: false,
  })

const failed = ({ status, retryAfter }: Answered) =>
  new SourceFailure({
    // Its own words may quote what was asked.
    reason: `HTTP ${status}`,
    transient: status === 429 || status >= 500,
    ...(status === 429 && { retryAfter: retryAfter ?? PAUSE_S }),
  })

const secondsOf = (header: string | null) => {
  const seconds = Number(header)
  return header !== null && Number.isFinite(seconds) && seconds > 0
    ? Math.ceil(seconds)
    : null
}

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE'

const request = (
  method: Method,
  url: string,
  token: string,
  payload?: unknown,
) =>
  Effect.gen(function* () {
    const fetch = yield* Fetch
    return yield* Effect.tryPromise({
      try: async (signal): Promise<Answered> => {
        const response = await fetch(url, {
          method,
          ...(payload !== undefined && { body: JSON.stringify(payload) }),
          headers: {
            ...(payload !== undefined && { 'Content-Type': JSON_API }),
            Accept: JSON_API,
            Authorization: `Bearer ${token}`,
            'User-Agent': 'finder/1.0',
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
          retryAfter: secondsOf(response.headers.get('retry-after')),
          body,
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

/** Her access ended on the way. */
class AccessEnded {
  readonly _tag = 'AccessEnded'
  readonly access: null | typeof ACCESS_REVOKED
  constructor(access: null | typeof ACCESS_REVOKED) {
    this.access = access
  }
}

type Token = (
  refused?: string,
) => Effect.Effect<string | null | typeof ACCESS_REVOKED, SourceFailure>

type Ask = (
  method: Method,
  path: string,
  query?: Readonly<Record<string, string>>,
  payload?: unknown,
) => Effect.Effect<Answered, SourceFailure | AccessEnded>

/** The requests of one run, one after another. Only a question is asked again
 * when nobody answers: a write may have landed. */
const asker = (tokenOf: Token, turn: Effect.Effect<void>): Ask => {
  let token: string | null = null
  const renew = (refused?: string) =>
    Effect.gen(function* () {
      const access = yield* tokenOf(refused)
      if (access === null || access === ACCESS_REVOKED)
        return yield* Effect.fail(new AccessEnded(access))
      token = access
      return access
    })
  return (method, path, query = {}, payload) =>
    Effect.gen(function* () {
      const search = new URLSearchParams(query).toString()
      const url = `${API}${path}${search && `?${search}`}`
      const last = method === 'GET' ? RETRIES : 1
      let renewed = false
      for (let tries = 1; ; tries++) {
        const bearer = token ?? (yield* renew())
        yield* turn
        const answered = yield* Effect.catchTag(
          request(method, url, bearer, payload),
          'SourceFailure',
          (failure) =>
            tries < last ? Effect.succeed(null) : Effect.fail(failure),
        )
        if (answered !== null) {
          // It ended early: revoked there, or renewed by the other process.
          if (answered.status === 401 && !renewed) {
            renewed = true
            yield* renew(bearer)
            continue
          }
          if (answered.status < 500 || tries >= last) return answered
        }
        yield* Effect.sleep(Duration.times(DOWN, 2 ** (tries - 1)))
      }
    })
}

/** The rows of a list, whole: it says how many there are. */
const rowsOf = (answered: Answered) =>
  Effect.gen(function* () {
    if (answered.status >= 400) return yield* failed(answered)
    const rows = field(answered.body, 'data')
    if (answered.body === undefined)
      return yield* new SourceFailure({
        reason: 'resposta não é JSON',
        transient: false,
      })
    if (!Array.isArray(rows)) return yield* invalid(answered.status)
    return rows as readonly unknown[]
  })

// What an answer says

const idOf = (row: unknown) => {
  const id = field(row, 'id')
  return (typeof id === 'string' || typeof id === 'number') &&
    /^[1-9]\d{0,14}$/.test(String(id))
    ? String(id)
    : null
}
const attributesOf = (row: unknown) => field(row, 'attributes')
const relatedOf = (row: unknown, name: string) =>
  field(field(field(row, 'relationships'), name), 'data')
const instantOf = (value: unknown) =>
  typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? value : null
const countOf = (value: unknown) =>
  typeof value === 'number' &&
  Number.isSafeInteger(value) &&
  value >= 0 &&
  value <= MOST_EPISODES
    ? value
    : null

/** An anime of the catalogue; null for an answer that does not say. */
const animeOf = (row: unknown): KitsuAnime | null => {
  const own = attributesOf(row)
  const nsfw = field(own, 'nsfw')
  const rating = field(own, 'ageRating')
  // With no word on it, nobody would know that a title is adult.
  if (
    typeof nsfw !== 'boolean' ||
    (rating !== null && typeof rating !== 'string')
  )
    return null
  return {
    adult: nsfw || rating === 'R18',
    // A new title may say none.
    episodes: countOf(field(own, 'episodeCount')) || null,
  }
}

const isStatus = (value: unknown): value is KitsuStatus =>
  typeof value === 'string' && Object.hasOwn(STATES, value)

/** An entry of hers; null for an answer that does not say all of it. */
const entryOf = (row: unknown): KitsuEntry | null => {
  const own = attributesOf(row)
  const id = idOf(row)
  const anime = idOf(relatedOf(row, 'anime'))
  const status = field(own, 'status')
  const progress = countOf(field(own, 'progress'))
  const twenty = field(own, 'ratingTwenty')
  if (
    id === null ||
    anime === null ||
    !isStatus(status) ||
    progress === null ||
    (twenty !== null &&
      !(
        typeof twenty === 'number' &&
        Number.isInteger(twenty) &&
        twenty >= 2 &&
        twenty <= 20
      ))
  )
    return null
  return {
    id,
    anime,
    status,
    progress,
    twenty,
    rewatching: field(own, 'reconsuming') === true,
    rewatches: countOf(field(own, 'reconsumeCount')) ?? 0,
    hasNotes: Boolean(field(own, 'notes')),
    startedAt: instantOf(field(own, 'startedAt')),
    finishedAt: instantOf(field(own, 'finishedAt')),
    progressedAt: instantOf(field(own, 'progressedAt')),
  }
}

/** What came with a page, by its type and number. */
const includedIn = (body: unknown) =>
  new Map(
    list(field(body, 'included')).map((row) => [
      `${String(field(row, 'type'))} ${idOf(row) ?? String(field(row, 'id'))}`,
      row,
    ]),
  )

const textOf = (value: unknown) =>
  typeof value === 'string' && value !== '' ? value : undefined

const titleOf = (
  anime: string,
  row: unknown,
  { episodes }: KitsuAnime,
  included: ReadonlyMap<string, unknown>,
): ServiceTitle => {
  const own = attributesOf(row)
  const found = new Map<NumberBase, Set<string>>()
  for (const one of list(relatedOf(row, 'mappings'))) {
    const mapping = attributesOf(
      included.get(`mappings ${String(field(one, 'id'))}`),
    )
    const site = field(mapping, 'externalSite')
    const base =
      typeof site === 'string' && Object.hasOwn(SITES, site)
        ? SITES[site]
        : undefined
    const id = textOf(field(mapping, 'externalId'))
    if (base && id !== undefined && /^[1-9]\d*$/.test(id))
      found.set(base, (found.get(base) ?? new Set()).add(id))
  }
  const name = textOf(field(own, 'canonicalTitle'))
  const slug = textOf(field(own, 'slug'))
  const year = Number(textOf(field(own, 'startDate'))?.slice(0, 4))
  return {
    // One of several parts is counted as a show.
    kind:
      field(own, 'subtype') === 'movie' && (episodes ?? 1) === 1
        ? 'film'
        : 'show',
    ids: {
      kitsu: anime,
      // Two numbers of one site do not say which is this one.
      ...Object.fromEntries(
        [...found].flatMap(([base, ids]) =>
          ids.size === 1 ? [[base, [...ids][0]!]] : [],
        ),
      ),
    },
    anime: true,
    ...(name !== undefined && { name }),
    ...(slug !== undefined && { slug }),
    ...(year > 1900 && { year }),
  }
}

/** All that an entry says, and whether it says how far she got. */
const changesOf = (
  title: ServiceTitle,
  entry: KitsuEntry,
  anime: KitsuAnime,
  savedAt: string,
) => {
  const film = title.kind === 'film'
  const { until, sure } = seenOf(entry, anime)
  const { status, twenty, finishedAt, progressedAt } = entry
  // Only the last episode has a day. A pause moves it, and in a rewatch it is
  // of another viewing.
  const last =
    entry.rewatching || entry.rewatches > 0
      ? finishedAt
      : status === 'completed'
        ? (finishedAt ?? progressedAt)
        : status === 'current'
          ? progressedAt
          : null
  const seen = film ? Math.min(1, status === 'completed' ? 1 : until) : until
  const state = STATES[status]
  const changes: ServiceChange[] = Array.from({ length: seen }, (_, i) => ({
    change: 'watched',
    title: film ? title : { ...title, kind: 'episode', number: i + 1 },
    at: i + 1 === seen ? last : null,
  }))
  if (twenty !== null)
    changes.push({
      change: 'rated',
      title,
      rating: tenOf(twenty),
      at: savedAt,
      // Between two of ours: only an undo needs to know.
      ...(twenty % 2 !== 0 && { exact: twenty }),
    })
  if (!film || (state !== 'watching' && state !== 'paused'))
    changes.push({ change: 'state', title, state, at: savedAt })
  return { changes, sure }
}

// Her list

interface Page {
  readonly ids: readonly string[]
  readonly changes: readonly ServiceChange[]
  readonly complete: readonly ServiceTitle[]
  readonly count: number
  /** The newest save, and how many entries are from after the last read. */
  readonly newest: string | null
  readonly created: number
}

const later = (a: string | null, b: string | null) =>
  a === null || (b !== null && Date.parse(b) > Date.parse(a)) ? b : a

/** Nothing of her notes is asked for: the Finder has no use for them. */
const FIELDS = {
  'fields[libraryEntries]':
    'status,progress,ratingTwenty,reconsuming,reconsumeCount,startedAt,finishedAt,progressedAt,createdAt,updatedAt,anime',
  'fields[anime]':
    'slug,canonicalTitle,episodeCount,subtype,startDate,ageRating,nsfw,mappings',
  'fields[mappings]': 'externalSite,externalId',
}

const pageOf = (
  body: unknown,
  rows: readonly unknown[],
  since: string | null,
  /** The last entry of the page before, which this one starts with. */
  last: string | null,
) => {
  const count = countOf(field(field(body, 'meta'), 'count'))
  if (count === null) return null
  const included = includedIn(body)
  const ids: string[] = []
  const changes: ServiceChange[] = []
  const complete: ServiceTitle[] = []
  let newest: string | null = null
  let created = 0
  for (const row of rows) {
    const entry = entryOf(row)
    const savedAt = instantOf(field(attributesOf(row), 'updatedAt'))
    const createdAt = instantOf(field(attributesOf(row), 'createdAt'))
    const own = entry && included.get(`anime ${entry.anime}`)
    const anime = animeOf(own)
    // One that cannot be read may be adult, or be taken for one that left.
    if (!entry || !savedAt || !createdAt || !anime) return null
    ids.push(entry.id)
    if (entry.id === last) continue
    newest = later(newest, savedAt)
    if (since !== null && Date.parse(createdAt) > Date.parse(since))
      created += 1
    if (anime.adult) continue
    const title = titleOf(entry.anime, own, anime, included)
    const said = changesOf(title, entry, anime, savedAt)
    // One at a time: an account may have a hundred thousand.
    for (const change of said.changes) changes.push(change)
    if (said.sure) complete.push(title)
  }
  return { ids, changes, complete, count, newest, created } satisfies Page
}

interface Cursor {
  readonly user: string
  readonly count: number
  readonly newest: string | null
}

const cursorOf = ({ user, count, newest }: Cursor) =>
  JSON.stringify({ user, count, newest })

const savedOf = (cursor: string | null): Cursor | null => {
  if (cursor === null) return null
  try {
    const saved: unknown = JSON.parse(cursor)
    const user = field(saved, 'user')
    const count = field(saved, 'count')
    const newest = field(saved, 'newest')
    return typeof user === 'string' &&
      typeof count === 'number' &&
      (newest === null || typeof newest === 'string')
      ? { user, count, newest }
      : null
  } catch {
    // Not one of ours: the whole list comes again.
    return null
  }
}

const userOf = (ask: Ask) =>
  Effect.gen(function* () {
    const answered = yield* ask('GET', '/users', {
      'filter[self]': 'true',
      'fields[users]': 'name',
    })
    const [user, ...others] = yield* rowsOf(answered)
    const id = idOf(user)
    if (id === null || others.length > 0) return yield* invalid()
    return id
  })

const mine = (user: string) => ({
  'filter[userId]': user,
  'filter[kind]': 'anime',
})

/** How many entries she has, and the newest save: any change moves one. */
const standing = (ask: Ask, user: string) =>
  Effect.gen(function* () {
    const answered = yield* ask('GET', '/library-entries', {
      ...mine(user),
      sort: '-updatedAt',
      'page[limit]': '1',
      'fields[libraryEntries]': 'updatedAt',
    })
    const [row] = yield* rowsOf(answered)
    const count = countOf(field(field(answered.body, 'meta'), 'count'))
    const newest = instantOf(field(attributesOf(row), 'updatedAt'))
    if (count === null || (newest === null) !== (count === 0))
      return yield* invalid()
    return { user, count, newest } satisfies Cursor
  })

/** Every page. Each one starts with the last row of the one before: when an
 * entry goes meanwhile the rows move, one would be missed, and it would read
 * as a deletion. */
const pagesOf = (ask: Ask, user: string, since: string | null) =>
  Effect.gen(function* () {
    const pages: Page[] = []
    let last: string | null = null
    let taken = 0
    for (;;) {
      const answered: Answered = yield* ask('GET', '/library-entries', {
        ...mine(user),
        ...(since !== null && { 'filter[since]': since }),
        include: 'anime,anime.mappings',
        sort: 'id',
        ...FIELDS,
        'page[limit]': String(PAGE),
        'page[offset]': String(Math.max(0, taken - 1)),
      })
      const rows = yield* rowsOf(answered)
      const page = pageOf(answered.body, rows, since, last)
      if (page === null) return yield* invalid(answered.status)
      const first = pages[0] ?? page
      if (page.count !== first.count || (last !== null && page.ids[0] !== last))
        return null
      const fresh = last === null ? page.ids.length : page.ids.length - 1
      pages.push(page)
      taken += fresh
      if (taken >= page.count) break
      // It says there are more, and gives none.
      if (fresh <= 0) return null
      last = page.ids.at(-1)!
    }
    const ids = new Set(pages.flatMap((page) => page.ids))
    return ids.size === pages[0]!.count ? pages : null
  })

const newestOf = (pages: readonly Page[], start: string | null = null) =>
  pages.reduce((newest, page) => later(newest, page.newest), start)

const told = (pages: readonly Page[]) => ({
  changes: pages.flatMap(({ changes }) => changes),
  complete: pages.flatMap(({ complete }) => complete),
})

const readWhole = (ask: Ask, user: string) =>
  Effect.gen(function* () {
    for (let tries = 1; ; tries++) {
      const pages = yield* pagesOf(ask, user, null)
      if (pages)
        return {
          ...told(pages),
          cursor: cursorOf({
            user,
            count: pages[0]!.count,
            newest: newestOf(pages),
          }),
          whole: true,
        } satisfies ServiceRead
      if (tries >= RETRIES)
        return yield* new SourceFailure({
          reason: 'HTTP 200 list_changed',
          transient: true,
        })
    }
  })

const readList = (ask: Ask, before: string | null) =>
  Effect.gen(function* () {
    const saved = savedOf(before)
    if (!saved) return yield* readWhole(ask, yield* userOf(ask))
    const { user } = saved
    const now = yield* standing(ask, user)
    if (cursorOf(now) === cursorOf(saved))
      return {
        changes: [],
        cursor: cursorOf(saved),
        whole: false,
      } satisfies ServiceRead
    const pages =
      saved.newest === null ? null : yield* pagesOf(ask, user, saved.newest)
    if (!pages) return yield* readWhole(ask, user)
    const created = pages.reduce((sum, page) => sum + page.created, 0)
    // As many as there were, with the new ones: none left.
    if (now.count !== saved.count + created) return yield* readWhole(ask, user)
    return {
      ...told(pages),
      // By the question: what she changed after it comes in the next read too.
      cursor: cursorOf(now),
      whole: false,
    } satisfies ServiceRead
  })

// Writing

const chunks = <A>(all: readonly A[], size: number) =>
  Array.from({ length: Math.ceil(all.length / size) }, (_, i) =>
    all.slice(i * size, (i + 1) * size),
  )

interface Holding {
  readonly entry: KitsuEntry | null
  readonly anime: KitsuAnime | null
}

/** What she has there now of each of the titles, by its number. */
const holdingsOf = (
  ask: Ask,
  user: string,
  groups: ReadonlyMap<string, readonly ServiceChange[]>,
) =>
  Effect.gen(function* () {
    const found = new Map<string, Holding>()
    for (const ids of chunks([...groups.keys()], NUMBERS_AT_ONCE)) {
      const answered = yield* ask('GET', '/library-entries', {
        ...mine(user),
        'filter[animeId]': ids.join(','),
        include: 'anime',
        'page[limit]': String(NUMBERS_AT_ONCE),
      })
      const rows = yield* rowsOf(answered)
      const included = includedIn(answered.body)
      for (const row of rows) {
        const entry = entryOf(row)
        const anime = entry && animeOf(included.get(`anime ${entry.anime}`))
        if (!entry || !anime || !ids.includes(entry.anime))
          return yield* invalid(answered.status)
        found.set(entry.anime, { entry, anime })
      }
      if (rows.length !== countOf(field(field(answered.body, 'meta'), 'count')))
        return yield* invalid(answered.status)
    }
    const lacks = [...groups].flatMap(([id, changes]) =>
      !found.has(id) && changes.some(adds) ? [id] : [],
    )
    for (const ids of chunks(lacks, ANIME_PAGE)) {
      const answered = yield* ask('GET', '/anime', {
        'filter[id]': ids.join(','),
        'fields[anime]': 'episodeCount,ageRating,nsfw',
        'page[limit]': String(ANIME_PAGE),
      })
      for (const row of yield* rowsOf(answered)) {
        const id = idOf(row)
        if (id !== null && ids.includes(id))
          found.set(id, { entry: null, anime: animeOf(row) })
      }
    }
    return found
  })

/** Nothing there to change: it refuses the title, or the entry is gone. */
const REFUSED: ReadonlySet<number> = new Set([404, 422])

/** Saves an entry, by its number or as a new one; null when it is refused. */
const save = (
  ask: Ask,
  user: string,
  anime: string,
  id: string | null,
  attributes: KitsuAttributes,
) =>
  Effect.gen(function* () {
    const data = {
      type: 'libraryEntries',
      ...(id !== null && { id }),
      attributes,
      ...(id === null && {
        relationships: {
          user: { data: { type: 'users', id: user } },
          anime: { data: { type: 'anime', id: anime } },
        },
      }),
    }
    const answered = yield* id === null
      ? ask('POST', '/library-entries', {}, { data })
      : ask('PATCH', `/library-entries/${id}`, {}, { data })
    if (REFUSED.has(answered.status)) return null
    if (answered.status >= 400) return yield* failed(answered)
    const row = field(answered.body, 'data')
    const saved = idOf(row)
    const status = field(attributesOf(row), 'status')
    if (saved === null || !isStatus(status))
      return yield* invalid(answered.status)
    return { id: saved, status }
  })

const put = (
  ask: Ask,
  user: string,
  anime: string,
  entry: KitsuEntry | null,
  { attributes, status, progressedAt }: NonNullable<KitsuPlan['save']>,
) =>
  Effect.gen(function* () {
    let saved = yield* save(ask, user, anime, entry?.id ?? null, attributes)
    if (saved === null) return false
    // Its own rules moved it: a paused one with its last episode is finished.
    if (saved.status !== status)
      saved = yield* save(ask, user, anime, saved.id, { status })
    if (saved !== null && progressedAt !== null)
      yield* save(ask, user, anime, saved.id, { progressedAt })
    return true
  })

const writeList = (ask: Ask, changes: readonly ServiceChange[]) =>
  Effect.gen(function* () {
    const known = changes.filter(isKitsu)
    const leftOut = changes.filter((change) => !isKitsu(change))
    if (known.length === 0) return { leftOut }
    const until = (yield* Clock.currentTimeMillis) + WRITE_MS
    const groups = Map.groupBy(known, ({ title }) => title.ids.kitsu!)
    const user = yield* userOf(ask)
    const held = yield* holdingsOf(ask, user, groups)
    const gone: string[] = []
    const saves: (() => ReturnType<typeof put>)[] = []
    const of = new Map<(typeof saves)[number], readonly ServiceChange[]>()
    for (const [anime, own] of groups) {
      const { entry, anime: about } = held.get(anime) ?? {
        entry: null,
        anime: null,
      }
      const plan = planOf(own, entry, about)
      leftOut.push(...plan.leftOut)
      if (plan.remove && entry) gone.push(entry.id)
      if (!plan.save) continue
      const next = plan.save
      const run = () => put(ask, user, anime, entry, next)
      saves.push(run)
      of.set(
        run,
        own.filter((one) => !plan.leftOut.includes(one)),
      )
    }
    // By their own numbers alone: with any other filter, or none, it would
    // take more than these.
    for (const ids of chunks(gone, NUMBERS_AT_ONCE)) {
      const answered = yield* ask('DELETE', '/library-entries/_bulk', {
        'filter[id]': ids.join(','),
      })
      if (answered.status >= 400 && answered.status !== 404)
        return yield* failed(answered)
    }
    for (const run of saves) {
      if ((yield* Clock.currentTimeMillis) > until)
        return yield* new SourceFailure({ reason: 'EPACED', transient: true })
      if (!(yield* run())) leftOut.push(...of.get(run)!)
    }
    return { leftOut }
  })

/** Kitsu, over the connection the app keeps. `windowMs` is for a test, whose
 * Kitsu has no limit. */
export const kitsuService = (
  connection: ServiceConnection,
  windowMs = WINDOW_MS,
): LiveService => {
  /** When each Pessoa's last requests went. */
  const recent = new Map<string, number[]>()
  const turnOf = (person: string) =>
    Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis
      for (const [other, times] of recent)
        if ((times.at(-1) ?? 0) + windowMs <= now) recent.delete(other)
      const times = recent.get(person) ?? []
      const oldest = times.at(-AT_ONCE)
      const at = oldest === undefined ? now : Math.max(now, oldest + windowMs)
      recent.set(person, [...times.slice(1 - AT_ONCE), at])
      if (at > now) yield* Effect.sleep(Duration.millis(at - now))
    })
  const asking = <A>(
    person: string,
    lease: string | undefined,
    run: (ask: Ask) => Effect.Effect<A, SourceFailure | AccessEnded>,
  ) =>
    run(
      asker(
        (refused) =>
          Effect.tryPromise({
            try: (signal) =>
              connection.accessToken(person, signal, refused, lease),
            catch: (error) =>
              new SourceFailure({
                reason: connectionFailure(error),
                transient: false,
              }),
          }),
        turnOf(person),
      ),
    ).pipe(
      Effect.catchTag('AccessEnded', ({ access }) => Effect.succeed(access)),
    )
  return {
    id: 'kitsu',
    name: 'Kitsu',
    numbers: KITSU_NUMBERS,
    scale: { max: 20, step: 1 },
    connection,
    oneEntry: true,
    counts: true,
    entryDates: true,
    account: (person, lease) =>
      asking(person, lease, (ask) => Effect.map(userOf(ask), (id) => ({ id }))),
    page: ({ slug }) =>
      slug === undefined
        ? null
        : `https://kitsu.app/anime/${encodeURIComponent(slug)}`,
    read: (person, cursor, lease) =>
      asking(person, lease, (ask) => readList(ask, cursor)).pipe(
        Effect.timeoutOrElse({
          duration: READ_LIMIT,
          orElse: () =>
            Effect.fail(
              new SourceFailure({ reason: 'timed out', transient: true }),
            ),
        }),
      ),
    cursor: (person, lease) =>
      asking(person, lease, (ask) =>
        Effect.gen(function* () {
          const user = yield* userOf(ask)
          return { cursor: cursorOf(yield* standing(ask, user)) }
        }),
      ),
    write: (person, changes, lease) =>
      asking(person, lease, (ask) => writeList(ask, changes)),
  }
}
