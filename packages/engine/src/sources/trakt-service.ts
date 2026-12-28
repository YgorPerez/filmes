import { Duration, Effect } from 'effect'
import {
  ACCESS_REVOKED,
  type LiveService,
  type NotePlays,
  type ServiceChange,
  type ServiceConnection,
  type ServiceRead,
  type ServiceState,
  type ServiceTitle,
} from './connected-service.ts'
import { field, list } from './json.ts'
import {
  readTraktLists,
  traktTimestamp,
  writeTrakt,
  type TraktItems,
  type TraktSyncPath,
} from './Source.ts'
import { logServiceFailure, SourceFailure } from './failure.ts'

// Trakt as a connected service (#4193), over the readers and the writer in `Source.ts`. It names a film, a show and an
// Episódio by their own IMDb numbers, and its scores go from 1 to 10, so a rating is the same on both sides. It has no
// read from a cursor here: each one brings the whole lists.

export const TRAKT_NUMBERS = ['imdb', 'tmdb', 'tvdb'] as const

const idsOf = (of: unknown): ServiceTitle['ids'] =>
  Object.fromEntries(
    TRAKT_NUMBERS.flatMap((base) => {
      const id = field(field(of, 'ids'), base)
      return typeof id === 'string' || typeof id === 'number'
        ? [[base, String(id)]]
        : []
    }),
  )

/** The title an item of a Trakt list names, or null when it is of another
 * kind. An Episódio Trakt has no IMDb number for goes by its place in the show. */
const titleOf = (item: unknown, kind: ServiceTitle['kind']) => {
  const own = field(item, kind === 'film' ? 'movie' : kind)
  if (own === undefined) return null
  const title: ServiceTitle = { kind, ids: idsOf(own) }
  if (kind !== 'episode' || title.ids.imdb !== undefined) return title
  const season = field(own, 'season')
  const number = field(own, 'number')
  return typeof season === 'number' && typeof number === 'number'
    ? { kind, ids: idsOf(field(item, 'show')), season, number }
    : title
}

const dateOf = (item: unknown, key: string) => {
  const date = field(item, key)
  return typeof date === 'string' ? date : null
}

type Items = readonly unknown[]

/** The changes `make` finds in a list's items of `kind`. */
const changesOf = (
  items: Items,
  kind: ServiceTitle['kind'],
  make: (title: ServiceTitle, item: unknown) => ServiceChange | null,
) =>
  items.flatMap((item) => {
    const title = titleOf(item, kind)
    const change = title && make(title, item)
    return change ? [change] : []
  })

const watched = (title: ServiceTitle, item: unknown): ServiceChange => {
  const play = field(item, 'id')
  return {
    change: 'watched',
    title,
    at: dateOf(item, 'watched_at'),
    ...(typeof play === 'number' && { play: String(play) }),
  }
}

const rated = (title: ServiceTitle, item: unknown): ServiceChange | null => {
  const rating = field(item, 'rating')
  return typeof rating === 'number'
    ? { change: 'rated', title, rating, at: dateOf(item, 'rated_at') }
    : null
}

const planned = (title: ServiceTitle, item: unknown): ServiceChange => ({
  change: 'state',
  title,
  state: 'planned',
  at: dateOf(item, 'listed_at'),
})

const left = (title: ServiceTitle, item: unknown): ServiceChange => ({
  change: 'state',
  title,
  state: 'left',
  at: dateOf(item, 'hidden_at'),
})

const timeOf = (change: ServiceChange) =>
  'at' in change && change.at !== null ? Date.parse(change.at) : null

/** Her shows on the watchlist and the dropped ones. A show may be in both:
 * where she is with it is what she said last, and Larguei with no date to
 * tell. */
const statesOf = (watchlist: Items, dropped: Items) => {
  const off = changesOf(dropped, 'show', left)
  const last = new Map(off.map((one) => [one.title.ids.imdb, one]))
  const on = changesOf(watchlist, 'show', planned).filter((one) => {
    const { imdb } = one.title.ids
    const gone = imdb === undefined ? undefined : last.get(imdb)
    if (gone === undefined) return true
    const [listed, hidden] = [timeOf(one), timeOf(gone)]
    if (listed === null || hidden === null || listed <= hidden) return false
    last.delete(imdb)
    return true
  })
  return [
    ...on,
    ...off.filter((one) => {
      const { imdb } = one.title.ids
      return imdb === undefined || last.has(imdb)
    }),
  ]
}

/** Her lists, by their keys in the kept snapshot (`imports/trakt.ts`). */
export const traktChanges = (lists: object): readonly ServiceChange[] => {
  const of = (key: string) => list(field(lists, key))
  return [
    ...changesOf(of('history'), 'film', watched),
    ...changesOf(of('episodeHistory'), 'episode', watched),
    ...changesOf(of('ratings'), 'film', rated),
    ...changesOf(of('showRatings'), 'show', rated),
    ...changesOf(of('episodeRatings'), 'episode', rated),
    ...changesOf(of('watchlist'), 'film', planned),
    ...statesOf(of('showWatchlist'), of('droppedShows')),
  ]
}

const STATE_LISTS = ['showWatchlist', 'droppedShows'] as const

const read = (connection: ServiceConnection, token: string) =>
  Effect.gen(function* () {
    const lists = yield* readTraktLists('me', connection.clientId, token)
    if (typeof lists === 'string')
      return yield* new SourceFailure({
        // What `readTraktLists` makes of each.
        reason: lists === 'private' ? 'HTTP 401/403' : 'HTTP 404',
        transient: false,
      })
    const { shows, showsFailed, cut } = lists
    // Where she is with a show is in two lists: without all of both, neither
    // says it, and what was known of it stays.
    const placed = STATE_LISTS.every(
      (key) => shows[key] !== undefined && !cut.includes(key),
    )
    const brought: ServiceRead = {
      changes: traktChanges({
        ...lists,
        ...shows,
        ...(!placed && { showWatchlist: [], droppedShows: [] }),
      }),
      cursor: null,
      whole: showsFailed === null && cut.length === 0,
    }
    return brought
  })

/** Trakt's lists of titles in a send. */
const LISTS = { film: 'movies', show: 'shows', episode: 'episodes' } as const

/** Quero ver is the watchlist, and Larguei the dropped shows. Pausado has no
 * place on Trakt, nor has a film she left. */
const STATES = { film: ['planned'], show: ['planned', 'left'] } as const

const isOf = (kind: ServiceChange['change']) => (one: ServiceChange) =>
  one.change === kind
const puts = (state: 'planned' | 'left') => (one: ServiceChange) =>
  one.change === 'state' && one.state === state
const leaves = (state: 'planned' | 'left') => (one: ServiceChange) =>
  'leaves' in one && one.leaves?.includes(state) === true

/** Where each change goes, in the order they are sent: the lists of a title
 * after the history, since a watch takes it off the watchlist, and it leaves one
 * only once it is in the other: with that refused, it would be in neither. */
const POSTS: ReadonlyArray<
  readonly [TraktSyncPath, (change: ServiceChange) => boolean]
> = [
  ['history/remove', isOf('unwatched')],
  ['history', isOf('watched')],
  ['watchlist', puts('planned')],
  ['hidden/dropped', puts('left')],
  ['watchlist/remove', leaves('planned')],
  ['hidden/dropped/remove', leaves('left')],
  ['ratings/remove', isOf('unrated')],
  ['ratings', isOf('rated')],
]

/** An instant as it is; of a day alone, its noon. */
const instant = (at: string) => (at.includes('T') ? at : traktTimestamp(at))

/** A change with the IMDb number Trakt takes its title by. */
type Named = { readonly change: ServiceChange; readonly imdb: string }

/** A change as Trakt's sync takes it. A watch with no day goes on the day the
 * title came out; a rating with none, on the day it arrives. */
const itemOf = (path: TraktSyncPath, { change, imdb }: Named) => ({
  ids: { imdb },
  ...(path === 'hidden/dropped' &&
    'at' in change &&
    change.at !== null && { hidden_at: instant(change.at) }),
  ...(change.change === 'watched' && {
    watched_at: change.at === null ? 'released' : instant(change.at),
  }),
  ...(change.change === 'rated' && {
    rating: change.rating,
    ...(change.at !== null && { rated_at: instant(change.at) }),
  }),
})

const playsIn = (change: ServiceChange) =>
  change.change === 'unwatched' ? change.plays : undefined

const bodyOf = (path: TraktSyncPath, due: readonly Named[]): TraktItems => {
  const plays = due.flatMap(({ change }) => playsIn(change) ?? [])
  const titles = due.filter(({ change }) => playsIn(change) === undefined)
  return {
    ...Object.fromEntries(
      [...Map.groupBy(titles, ({ change }) => LISTS[change.title.kind])].map(
        ([list, named]) => [list, named.map((one) => itemOf(path, one))],
      ),
    ),
    // By their own numbers: the others of the title stay.
    ...(plays.length > 0 && { ids: plays.map(Number) }),
  }
}

/** The account takes no more titles in a list: a free one's watchlist. */
const isFull = (path: TraktSyncPath, failure: SourceFailure) =>
  (path === 'watchlist' || path === 'hidden/dropped') &&
  failure.reason === 'HTTP 420'

/** The changes Trakt can take, and the ones it has no number or place for. */
const sorted = (changes: readonly ServiceChange[]) => {
  const named: Named[] = []
  const without: ServiceChange[] = []
  for (const change of changes) {
    const { ids, number, kind } = change.title
    const places: readonly ServiceState[] =
      kind === 'episode' ? [] : STATES[kind]
    if (
      ids.imdb === undefined ||
      number !== undefined ||
      (change.change === 'state' && !places.includes(change.state))
    )
      without.push(change)
    else named.push({ change, imdb: ids.imdb })
  }
  return { named, without }
}

const write = (
  connection: ServiceConnection,
  person: string,
  changes: readonly ServiceChange[],
  lease?: string,
  notes?: NotePlays,
) =>
  Effect.gen(function* () {
    const { named, without } = sorted(changes)
    const unknown = new Set<string>()
    const full: ServiceChange[] = []
    let posted = false
    for (const [path, goes] of POSTS) {
      // A title Trakt did not know a post ago does not go again.
      const due = named.filter(
        ({ change, imdb }) =>
          goes(change) && !unknown.has(imdb) && !full.includes(change),
      )
      if (due.length === 0) continue
      for (let i = 0; i < due.length; i += 100) {
        if (lease && posted) yield* Effect.sleep(Duration.millis(1050))
        posted = true
        const some = due.slice(i, i + 100)
        const request = writeTrakt(path, bodyOf(path, some), connection, person)
        const missing = yield* (
          path === 'history' && notes
            ? notes(
                some.map(({ imdb }) => imdb),
                request,
              )
            : request
        ).pipe(
          // What else she has still goes.
          Effect.catchIf(
            (failure): failure is SourceFailure =>
              failure instanceof SourceFailure && isFull(path, failure),
            (failure) =>
              Effect.gen(function* () {
                yield* logServiceFailure('trakt', 'send', failure)
                full.push(...some.map(({ change }) => change))
                return []
              }),
          ),
        )
        if (missing === null || missing === ACCESS_REVOKED) return missing
        for (const imdb of missing) unknown.add(imdb)
      }
    }
    // In the order Trakt said them.
    const left = [...unknown].flatMap((id) =>
      named.filter(({ imdb }) => imdb === id).map(({ change }) => change),
    )
    return { leftOut: [...left, ...full, ...without] }
  })

/** For all the pages of her lists, inside the lease of a sync and with time
 * left to send. 20,000 items are 80 pages, four at a time. */
const READ_MS = 4 * 60_000
/** One that took longer than that would again, and spend her quota each time
 * she opens the Finder. */
const SLOW_WAIT_S = 6 * 60 * 60

/** Trakt keeps a list it answered for up to an hour (`s-maxage=3600`), and a
 * write does not always clear it: trakt/trakt-api#733. */
const STALE_MS = 60 * 60_000

/** Trakt, over the connection the app keeps. */
export const traktService = (connection: ServiceConnection): LiveService => ({
  id: 'trakt',
  episodeIds: true,
  plays: true,
  states: STATES,
  staleMs: STALE_MS,
  name: 'Trakt',
  numbers: TRAKT_NUMBERS,
  scale: { max: 10, step: 1 },
  connection,
  read: (person, _cursor, lease) =>
    Effect.gen(function* () {
      const token = yield* Effect.tryPromise({
        try: (signal) =>
          lease === undefined
            ? connection.accessToken(person, signal)
            : connection.accessToken(person, signal, undefined, lease),
        catch: () =>
          new SourceFailure({
            reason: 'não deu para ler a conexão com o Trakt',
            transient: false,
          }),
      })
      return token === null || token === ACCESS_REVOKED
        ? token
        : yield* read(connection, token)
    }).pipe(
      Effect.timeoutOrElse({
        duration: READ_MS,
        orElse: () =>
          Effect.fail(
            new SourceFailure({
              reason: 'timed out',
              transient: false,
              retryAfter: SLOW_WAIT_S,
            }),
          ),
      }),
    ),
  write: (person, changes, lease, notes) =>
    write(
      lease === undefined
        ? connection
        : {
            ...connection,
            accessToken: (slug, signal, refused) =>
              connection.accessToken(slug, signal, refused, lease),
          },
      person,
      changes,
      lease,
      notes,
    ),
})
