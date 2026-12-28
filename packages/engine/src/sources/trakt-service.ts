import { Duration, Effect } from 'effect'
import {
  ACCESS_REVOKED,
  type LiveService,
  type ServiceChange,
  type ServiceConnection,
  type ServiceRead,
  type ServiceTitle,
} from './connected-service.ts'
import { field, list } from './json.ts'
import {
  logServiceFailure,
  readTraktLists,
  SourceFailure,
  TRAKT_PAGE,
  traktTimestamp,
  writeTrakt,
  type TraktItems,
  type TraktSyncPath,
} from './Source.ts'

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

/** Whether a paged list may have stopped at a page that did not come. */
const cut = (items: Items = []) =>
  items.length > 0 && items.length % TRAKT_PAGE === 0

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
    ...changesOf(of('showWatchlist'), 'show', planned),
  ]
}

const read = (connection: ServiceConnection, token: string) =>
  Effect.gen(function* () {
    const lists = yield* readTraktLists('me', connection.clientId, token)
    if (typeof lists === 'string')
      return yield* new SourceFailure({
        // What `readTraktLists` makes of each.
        reason: lists === 'private' ? 'HTTP 401/403' : 'HTTP 404',
        transient: false,
      })
    const { history, shows, showsFailed } = lists
    const brought: ServiceRead = {
      changes: traktChanges({ ...lists, ...shows }),
      cursor: null,
      whole:
        showsFailed === null && !cut(history) && !cut(shows.episodeHistory),
    }
    return brought
  })

/** Trakt's lists of titles in a send. */
const LISTS = { film: 'movies', show: 'shows', episode: 'episodes' } as const

/** Where each kind of change goes, in the order they are sent. Only planned
 * has a place here, on the watchlist: after the history, since a watch takes
 * its title off that list. */
const POSTS = [
  ['watchlist/remove', 'unlisted'],
  ['history/remove', 'unwatched'],
  ['history', 'watched'],
  ['watchlist', 'state'],
  ['ratings/remove', 'unrated'],
  ['ratings', 'rated'],
] as const satisfies ReadonlyArray<
  readonly [TraktSyncPath, ServiceChange['change']]
>

/** An instant as it is; of a day alone, its noon. */
const instant = (at: string) => (at.includes('T') ? at : traktTimestamp(at))

/** A change with the IMDb number Trakt takes its title by. */
type Named = { readonly change: ServiceChange; readonly imdb: string }

/** A change as Trakt's sync takes it. A watch with no day goes on the day the
 * title came out; a rating with none, on the day it arrives. */
const itemOf = ({ change, imdb }: Named) => ({
  ids: { imdb },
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

const bodyOf = (due: readonly Named[]): TraktItems => {
  const plays = due.flatMap(({ change }) => playsIn(change) ?? [])
  const titles = due.filter(({ change }) => playsIn(change) === undefined)
  return {
    ...Object.fromEntries(
      [...Map.groupBy(titles, ({ change }) => LISTS[change.title.kind])].map(
        ([list, named]) => [list, named.map(itemOf)],
      ),
    ),
    // By their own numbers: the others of the title stay.
    ...(plays.length > 0 && { ids: plays.map(Number) }),
  }
}

/** A free account's watchlist is full. */
const isFull = (failure: SourceFailure) => failure.reason === 'HTTP 420'

/** The changes Trakt can take, and the ones it has no number or place for. */
const sorted = (changes: readonly ServiceChange[]) => {
  const named: Named[] = []
  const without: ServiceChange[] = []
  for (const change of changes) {
    const { ids, number } = change.title
    if (
      ids.imdb === undefined ||
      number !== undefined ||
      (change.change === 'state' && change.state !== 'planned')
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
) =>
  Effect.gen(function* () {
    const { named, without } = sorted(changes)
    const unknown = new Set<string>()
    const full: ServiceChange[] = []
    let posted = false
    for (const [path, kind] of POSTS) {
      // A title Trakt did not know a post ago does not go again.
      const due = named.filter(
        ({ change, imdb }) => change.change === kind && !unknown.has(imdb),
      )
      if (due.length === 0) continue
      for (let i = 0; i < due.length; i += 100) {
        if (lease && posted) yield* Effect.sleep(Duration.millis(1050))
        posted = true
        const some = due.slice(i, i + 100)
        const missing = yield* writeTrakt(
          path,
          bodyOf(some),
          connection,
          person,
        ).pipe(
          // What else she has still goes.
          Effect.catchIf(
            (failure) => path === 'watchlist' && isFull(failure),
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

/** Trakt, over the connection the app keeps. */
export const traktService = (connection: ServiceConnection): LiveService => ({
  id: 'trakt',
  episodeIds: true,
  plays: true,
  states: ['planned'],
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
    }),
  write: (person, changes, lease) =>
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
    ),
})
