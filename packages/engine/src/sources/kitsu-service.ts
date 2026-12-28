import { Clock, Duration, Effect } from 'effect'
import {
  ACCESS_REVOKED,
  type LiveService,
  type NumberBase,
  type ServiceChange,
  type ServiceConnection,
  type ServiceRead,
  type ServiceTitle,
} from './connected-service.ts'
import {
  adds,
  isKitsu,
  STATES,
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

// Asking

/** No limit is written anywhere. Mihon, which its users have on their phones,
 * keeps to 8 requests in 15 seconds for each. */
const AT_ONCE = 8
const WINDOW_MS = 15_000
const RETRIES = 3
const DOWN = Duration.seconds(2)
/** When it asks for a pause and does not say how long. */
const PAUSE_S = 60
/** Her whole list, with every pause. A sync has a lease of six minutes, and
 * is cut half a minute before its end: with what a send takes, and the request
 * that is under way as its time ends, this has to fit in it. */
export const KITSU_READ_MS = 3 * 60_000
/** What does not go now is found by the next read, and goes then. */
export const KITSU_WRITE_MS = 100_000
/** The question, the save and the dates of one entry: they go together, and
 * no pause comes between them. */
const TOGETHER = 3

/** Rows in a page of her list, which come with their titles. */
const PAGE = 200
/** Its own limit for a page of titles. */
const ANIME_PAGE = 20
/** Missing titles that one read asks about, in time for the rest of it. More
 * than the limits let go at once: that many gone are a question for her. */
const MOST_MISSING = 1000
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
  /** How many requests, this one the first, are to go with no pause. */
  together?: number,
) => Effect.Effect<Answered, SourceFailure | AccessEnded>

/** The requests of one run, one after another. Only a question is asked again
 * when nobody answers: a write may have landed. */
const asker = (
  tokenOf: Token,
  turn: (together: number) => Effect.Effect<void>,
): Ask => {
  let token: string | null = null
  const renew = (refused?: string) =>
    Effect.gen(function* () {
      const access = yield* tokenOf(refused)
      if (access === null || access === ACCESS_REVOKED)
        return yield* Effect.fail(new AccessEnded(access))
      token = access
      return access
    })
  return (method, path, query = {}, payload, together = 1) =>
    Effect.gen(function* () {
      const search = new URLSearchParams(query).toString()
      const url = `${API}${path}${search && `?${search}`}`
      const last = method === 'GET' ? RETRIES : 1
      let renewed = false
      for (let tries = 1; ; tries++) {
        const bearer = token ?? (yield* renew())
        yield* turn(together)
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
  const dates = {
    started: entry.startedAt,
    progressed: progressedAt,
    finished: finishedAt,
  }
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
    changes.push({ change: 'state', title, state, at: savedAt, dates })
  return { changes, sure }
}

const chunks = <A>(all: readonly A[], size: number) =>
  Array.from({ length: Math.ceil(all.length / size) }, (_, i) =>
    all.slice(i * size, (i + 1) * size),
  )

/** What each of the titles is, at most `ANIME_PAGE` of them. */
const animeBy = (ask: Ask, ids: readonly string[]) =>
  ask('GET', '/anime', {
    'filter[id]': ids.join(','),
    'fields[anime]': 'episodeCount,ageRating,nsfw',
    'page[limit]': String(ANIME_PAGE),
  })

// Her list

interface Page {
  readonly ids: readonly string[]
  /** The numbers of their titles. */
  readonly numbers: readonly string[]
  readonly changes: readonly ServiceChange[]
  readonly complete: readonly ServiceTitle[]
  /** The numbers of the adult ones and of the ones that cannot be read. */
  readonly withheld: readonly string[]
  /** What could not be read, one for each entry. */
  readonly unread: readonly ('nsfw' | 'entry')[]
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
  const numbers: string[] = []
  const changes: ServiceChange[] = []
  const complete: ServiceTitle[] = []
  const withheld: string[] = []
  const unread: ('nsfw' | 'entry')[] = []
  let newest: string | null = null
  let created = 0
  for (const row of rows) {
    const id = idOf(row)
    const number = idOf(relatedOf(row, 'anime'))
    const entry = entryOf(row)
    const savedAt = instantOf(field(attributesOf(row), 'updatedAt'))
    const createdAt = instantOf(field(attributesOf(row), 'createdAt'))
    // Without these nobody knows what there is, nor what is new.
    if (!id || !number || !savedAt || !createdAt) return null
    const own = included.get(`anime ${number}`)
    const anime = animeOf(own)
    ids.push(id)
    numbers.push(number)
    if (id === last) continue
    newest = later(newest, savedAt)
    if (since !== null && Date.parse(createdAt) > Date.parse(since))
      created += 1
    // One that does not say may be adult too.
    if (!entry || !anime || anime.adult) {
      withheld.push(`kitsu:${number}`)
      if (!entry || !anime) unread.push(anime ? 'entry' : 'nsfw')
      continue
    }
    const title = titleOf(entry.anime, own, anime, included)
    const said = changesOf(title, entry, anime, savedAt)
    // One at a time: an account may have a hundred thousand.
    for (const change of said.changes) changes.push(change)
    if (said.sure) complete.push(title)
  }
  return {
    ids,
    numbers,
    changes,
    complete,
    withheld,
    unread,
    count,
    newest,
    created,
  } satisfies Page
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

const told = (pages: readonly Page[]) => {
  const withheld = pages.flatMap((page) => page.withheld)
  return {
    changes: pages.flatMap(({ changes }) => changes),
    complete: pages.flatMap(({ complete }) => complete),
    ...(withheld.length > 0 && { withheld }),
  }
}

/** Says which kind of thing could not be read, and of how many entries. */
const logUnread = (pages: readonly Page[]) =>
  Effect.forEach(
    Map.groupBy(
      pages.flatMap(({ unread }) => unread),
      (kind) => kind,
    ),
    ([kind, all]) =>
      Effect.logWarning(
        `connected service kitsu: read withheld ${all.length} with no usable ${kind}`,
      ),
    { discard: true },
  )

/** Which of the titles Kitsu may be hiding from her: it gives no row of an
 * adult one, in her list or by its number. Only one that it shows, and that is
 * not adult, did she really take out. */
const hiddenOf = (ask: Ask, numbers: readonly string[]) =>
  Effect.gen(function* () {
    const shown = new Set<string>()
    for (const ids of chunks(numbers, ANIME_PAGE)) {
      const answered = yield* animeBy(ask, ids)
      for (const row of yield* rowsOf(answered)) {
        const id = idOf(row)
        const anime = animeOf(row)
        if (id !== null && anime && !anime.adult) shown.add(id)
      }
    }
    return numbers.filter((id) => !shown.has(id))
  })

const readWhole = (ask: Ask, user: string, known: readonly string[]) =>
  Effect.gen(function* () {
    for (let tries = 1; ; tries++) {
      const pages = yield* pagesOf(ask, user, null)
      if (pages) {
        yield* logUnread(pages)
        const has = new Set(pages.flatMap(({ numbers }) => numbers))
        // When this fails so does the read, and nothing is gone.
        const missing = known.filter((number) => !has.has(number))
        const unasked = missing.slice(MOST_MISSING)
        const hidden = [
          ...(yield* hiddenOf(ask, missing.slice(0, MOST_MISSING))),
          // Nobody knows of these: the next read is whole again.
          ...unasked,
        ]
        const { withheld = [], ...rest } = told(pages)
        const all = [...withheld, ...hidden.map((number) => `kitsu:${number}`)]
        return {
          ...rest,
          ...(all.length > 0 && { withheld: all }),
          cursor:
            unasked.length > 0
              ? null
              : cursorOf({
                  user,
                  count: pages[0]!.count,
                  newest: newestOf(pages),
                }),
          whole: true,
        } satisfies ServiceRead
      }
      if (tries >= RETRIES)
        return yield* new SourceFailure({
          reason: 'HTTP 200 list_changed',
          transient: true,
        })
    }
  })

const readList = (ask: Ask, before: string | null, known: readonly string[]) =>
  Effect.gen(function* () {
    const saved = savedOf(before)
    if (!saved) return yield* readWhole(ask, yield* userOf(ask), known)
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
    if (!pages) return yield* readWhole(ask, user, known)
    const created = pages.reduce((sum, page) => sum + page.created, 0)
    // As many as there were, with the new ones: none left.
    if (now.count !== saved.count + created)
      return yield* readWhole(ask, user, known)
    yield* logUnread(pages)
    return {
      ...told(pages),
      // By the question: what she changed after it comes in the next read too.
      cursor: cursorOf(now),
      whole: false,
    } satisfies ServiceRead
  })

// Writing

interface Holding {
  readonly entry: KitsuEntry | null
  readonly anime: KitsuAnime | null
  /** She has one, and its answer does not say all of it. */
  readonly unread?: true
}

const NO_ENTRY: Holding = { entry: null, anime: null }

/** What she has there now of each of the titles, by its number. */
const holdingsOf = (
  ask: Ask,
  user: string,
  groups: ReadonlyMap<string, readonly ServiceChange[]>,
  together?: number,
) =>
  Effect.gen(function* () {
    const found = new Map<string, Holding>()
    for (const ids of chunks([...groups.keys()], NUMBERS_AT_ONCE)) {
      const answered = yield* ask(
        'GET',
        '/library-entries',
        {
          ...mine(user),
          'filter[animeId]': ids.join(','),
          include: 'anime',
          'page[limit]': String(NUMBERS_AT_ONCE),
        },
        undefined,
        together,
      )
      const rows = yield* rowsOf(answered)
      const included = includedIn(answered.body)
      for (const row of rows) {
        const number = idOf(relatedOf(row, 'anime'))
        if (number === null || !ids.includes(number))
          return yield* invalid(answered.status)
        const entry = entryOf(row)
        const anime = animeOf(included.get(`anime ${number}`))
        found.set(number, { entry, anime, ...(!entry && { unread: true }) })
      }
      if (rows.length !== countOf(field(field(answered.body, 'meta'), 'count')))
        return yield* invalid(answered.status)
    }
    const lacks = [...groups].flatMap(([id, changes]) =>
      !found.has(id) && changes.some(adds) ? [id] : [],
    )
    for (const ids of chunks(lacks, ANIME_PAGE)) {
      const answered = yield* animeBy(ask, ids)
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
    const own = attributesOf(row)
    const saved = idOf(row)
    const status = field(own, 'status')
    if (saved === null || !isStatus(status))
      return yield* invalid(answered.status)
    return {
      id: saved,
      status,
      startedAt: instantOf(field(own, 'startedAt')),
      finishedAt: instantOf(field(own, 'finishedAt')),
      progressedAt: instantOf(field(own, 'progressedAt')),
    }
  })

const DATES = ['startedAt', 'finishedAt', 'progressedAt'] as const

const isAt = (at: string | null, other: string | null) =>
  at === other ||
  (at !== null && other !== null && Date.parse(at) === Date.parse(other))

const put = (
  ask: Ask,
  user: string,
  anime: string,
  entry: KitsuEntry | null,
  { attributes, status, dates, finishes }: NonNullable<KitsuPlan['save']>,
) =>
  Effect.gen(function* () {
    let saved = yield* save(ask, user, anime, entry?.id ?? null, attributes)
    if (saved === null) return false
    // Its own rules moved it: a paused one with its last episode is finished.
    if (saved.status !== status)
      saved = yield* save(ask, user, anime, saved.id, {
        status,
        ...(finishes && dates),
      })
    if (saved === null || finishes) return true
    const lacks = DATES.flatMap((name) => {
      const at = dates[name]
      return at === undefined || isAt(saved[name], at) ? [] : [[name, at]]
    })
    if (lacks.length > 0)
      yield* save(ask, user, anime, saved.id, Object.fromEntries(lacks))
    return true
  })

const writeList = (ask: Ask, changes: readonly ServiceChange[]) =>
  Effect.gen(function* () {
    const known = changes.filter(isKitsu)
    const leftOut = changes.filter((change) => !isKitsu(change))
    if (known.length === 0) return { leftOut }
    const until = (yield* Clock.currentTimeMillis) + KITSU_WRITE_MS
    const groups = Map.groupBy(known, ({ title }) => title.ids.kitsu!)
    const user = yield* userOf(ask)
    const planned = (held: ReadonlyMap<string, Holding>, anime: string) => {
      const own = groups.get(anime)!
      const { entry, anime: about, unread } = held.get(anime) ?? NO_ENTRY
      const plan: KitsuPlan = unread
        ? { leftOut: own }
        : planOf(own, entry, about)
      if (entry && about && !about.adult && own.some(isUntold))
        untold.add(anime)
      return { own, entry, plan }
    }
    const untold = new Set<string>()
    /** What is there right now of some of them. */
    const lookAgain = (ids: readonly string[], together?: number) =>
      holdingsOf(
        ask,
        user,
        new Map(ids.map((id) => [id, groups.get(id)!])),
        together,
      )
    const held = yield* holdingsOf(ask, user, groups)
    const gone: string[] = []
    const saves: string[] = []
    for (const anime of groups.keys()) {
      const { plan } = planned(held, anime)
      if (plan.remove) gone.push(anime)
      else if (plan.save) saves.push(anime)
      else leftOut.push(...plan.leftOut)
    }
    // The first look only says what there is to do. She may move any of them
    // while the others go, so each is looked at again right before its write.
    for (const ids of chunks(gone, NUMBERS_AT_ONCE)) {
      const now = yield* lookAgain(ids, 2)
      const out = ids.flatMap((anime) => {
        const { own, entry, plan } = planned(now, anime)
        if (plan.remove && entry) return [entry.id]
        leftOut.push(...own)
        return []
      })
      if (out.length === 0) continue
      // By their own numbers alone: with any other filter, or none, it would
      // take more than these.
      const answered = yield* ask('DELETE', '/library-entries/_bulk', {
        'filter[id]': out.join(','),
      })
      if (answered.status >= 400 && answered.status !== 404)
        return yield* failed(answered)
    }
    for (const anime of saves) {
      if ((yield* Clock.currentTimeMillis) > until)
        return yield* new SourceFailure({ reason: 'EPACED', transient: true })
      // Kitsu refuses a second entry of one title by itself.
      const now = held.get(anime)?.entry
        ? yield* lookAgain([anime], TOGETHER)
        : held
      const { own, entry, plan } = planned(now, anime)
      const saved =
        !plan.save || (yield* put(ask, user, anime, entry, plan.save))
      leftOut.push(...(saved && !plan.remove ? plan.leftOut : own))
    }
    return { leftOut, ...(untold.size > 0 && { untold: true as const }) }
  })

/** The Finder knew of no entry of hers. */
const isUntold = ({ agreed }: ServiceChange) => agreed === null

/** Kitsu, over the connection the app keeps. `windowMs` is for a test, whose
 * Kitsu has no limit. */
export const kitsuService = (
  connection: ServiceConnection,
  windowMs = WINDOW_MS,
): LiveService => {
  /** When each Pessoa's last requests went. */
  const recent = new Map<string, number[]>()
  const turnOf = (person: string) => (together: number) =>
    Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis
      for (const [other, times] of recent)
        if ((times.at(-1) ?? 0) + windowMs <= now) recent.delete(other)
      const times = recent.get(person) ?? []
      const oldest = times.at(together - 1 - AT_ONCE)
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
    hides: true,
    entryDates: true,
    account: (person, lease) =>
      asking(person, lease, (ask) => Effect.map(userOf(ask), (id) => ({ id }))),
    page: ({ slug }) =>
      slug === undefined
        ? null
        : `https://kitsu.app/anime/${encodeURIComponent(slug)}`,
    read: (person, cursor, lease, known = []) =>
      asking(person, lease, (ask) => readList(ask, cursor, known)).pipe(
        Effect.timeoutOrElse({
          duration: Duration.millis(KITSU_READ_MS),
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
