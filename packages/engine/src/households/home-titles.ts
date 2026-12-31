import { Cause, Effect } from 'effect'
import type { ClassIndRating } from '../catalog/credits.ts'
import { NameReader } from '../catalog/title-names.ts'
import { DataStore } from '../data/DataStore.ts'
import { sleepWithoutHolding } from '../data/transfer.ts'
import { resolvePerson } from '../people/people.ts'
import type { Person } from '../people/Person.ts'
import { keepAsLast, lastHome } from '../recommendation/last-home.ts'
import {
  allowedShelves,
  choicesOf,
  ShelfCache,
  shelves,
  suggestedShows,
} from '../recommendation/shelves.ts'
import { BackgroundReads } from '../runtime/BackgroundReads.ts'
import { giveTurn } from '../runtime/RankingTurns.ts'
import { RestartStore } from '../runtime/RestartStore.ts'
import {
  readyRead,
  ResultCache,
  Run,
  sharedKey,
  sharedRead,
} from '../runtime/Run.ts'
import { Timing, timedPart } from '../runtime/timing.ts'
import { attendedSessions } from '../sessions/directory.ts'
import { type CacheScope, readerTitleNames } from '../sqlite/Sqlite.ts'
import { digest } from './access.ts'
import type { ChildLimit } from './child-limit.ts'

// The Prateleiras and the Séries of a home, and who makes them when. Someone who opens hers gets the ones ready for what
// she likes now; else the last of today, through the current Fatos, while the new ones are made behind (#5151); and only
// with neither she waits.

/** What of her document the home's rows read: all of it but where she
 * stopped playing, which the TV writes every few seconds (#2632). */
export const digestWithoutPlayback = (viewer: Person) => {
  const { playbackPositions: _, playbackEvents: __, ...taste } = viewer
  return digest(
    JSON.stringify({
      ...taste,
      playbackRatings: [...(taste.playbackRatings ?? [])],
    }),
  )
}

type Limit = ChildLimit | null | undefined

/** Whose home: one is kept for each. */
const whoseHome = (person: string, limit: Limit) =>
  JSON.stringify([person, limit?.maxRating ?? null])

/** What names a home's rows across a restart (#3429): their input and the
 * last change of users.sqlite that touches what they read. None when the
 * derived database may lack a change: the rows would lack it too. */
const homeKey = (whose: string, input: unknown, scope: CacheScope) =>
  Effect.gen(function* () {
    const store = yield* DataStore
    if (store.stateFor === undefined) return undefined
    const state = yield* store.stateFor(scope)
    if (state.touched === undefined) return undefined
    if (!(yield* (yield* RestartStore).inSync(state))) return undefined
    const read = JSON.stringify([
      input,
      scope,
      state.users,
      state.touched,
      yield* readerTitleNames,
    ])
    return { whose, read }
  })

const HOME = 'homeTitles'

/** How long rows made without the answer of a source serve before they are
 * made again (#2686). */
export const INCOMPLETE_MS = 5 * 60_000

/** What her rows are computed from. Of the Sessions, only those she is or was
 * in count: a Voto in one of strangers leaves her rows alone. Nor does a
 * change to a Casa touch them: each cost her some 11 s on the VPS (Falha 10). */
const homeAsked = Effect.fnUntraced(function* (viewer: Person, limit: Limit) {
  const person = viewer.slug
  const maxRating: ClassIndRating | null = limit?.maxRating ?? null
  return {
    input: [person, digestWithoutPlayback(viewer), maxRating],
    options: {
      scope: {
        catalog: true,
        sessions: yield* attendedSessions(person),
        outsideDocument: [person],
        households: false,
      },
      perViewer: false,
      clone: false,
      incompleteFor: INCOMPLETE_MS,
    },
  } as const
})

/** Makes her Prateleiras and Séries within `limit`, for the site and the app
 * (#2795), or takes the ones ready. One computation per Pessoa, limit and day
 * while her taste is the same (#2632): the loads that ask meanwhile wait for
 * it, and a reload reads it back. The shows go first: their job brings the
 * shelves. */
export const makeHome = Effect.fnUntraced(function* (
  viewer: Person,
  limit: Limit,
  /** Somebody waits for them: the homes made behind let these go first. */
  waited = false,
) {
  const { turns } = (yield* ResultCache).homes
  const person = viewer.slug
  const whose = whoseHome(person, limit)
  const { input, options } = yield* homeAsked(viewer, limit)
  const rows = Effect.gen(function* () {
    const choices = choicesOf(viewer, yield* readerTitleNames)
    const shows = yield* timedPart(
      'finderShows',
      suggestedShows({
        person,
        maxRating: limit?.maxRating,
        choices,
        key: yield* homeKey(whose, input, options.scope),
      }),
    )
    const result = yield* timedPart(
      'finderFilms',
      limit ? allowedShelves({ person }, limit) : shelves({ person }),
    )
    // Also without the answer of a source: nobody waits for the next ones.
    yield* keepAsLast(whose, person, { choices, shows })
    return { shows, shelves: result.shelves }
  })
  return yield* sharedRead(
    HOME,
    input,
    waited ? turns.awaited(rows) : rows,
    options,
  )
})

/** Whether the first look at her home since the start finds the one kept
 * before it still current. */
const currentBefore = Effect.fnUntraced(function* (
  whose: string,
  input: unknown,
  scope: CacheScope,
) {
  const { today } = yield* Run
  if ((yield* ShelfCache).lastHome(whose, today) !== undefined) return false
  const key = yield* homeKey(whose, input, scope)
  if (key === undefined) return false
  return (yield* (yield* RestartStore).home(today, key)) !== undefined
})

type HomeTitles = Effect.Success<ReturnType<typeof makeHome>>

/** Her rows for a screen, now if there are any of today. */
export const homeTitles = Effect.fnUntraced(function* (
  viewer: Person,
  limit: Limit,
  waited = false,
) {
  const { input, options } = yield* homeAsked(viewer, limit)
  const ready = yield* readyRead<HomeTitles>(HOME, input, options)
  if (ready !== undefined) return ready.value
  const whose = whoseHome(viewer.slug, limit)
  // One kept before a restart and still current costs nothing to take.
  const last: HomeTitles | undefined = (yield* currentBefore(
    whose,
    input,
    options.scope,
  ))
    ? undefined
    : yield* lastHome(whose, viewer, limit)
  if (last === undefined) return yield* makeHome(viewer, limit, waited)
  yield* startBehind(viewer.slug, limit)
  return last
})

/** Says the titles by the names `person` reads, as her own load asks for them
 * (#4187): the rows are kept by those too. */
export const readBy = (person: string) =>
  Effect.provideService(NameReader, person)

/** What was not made ahead, and only the type of its failure. */
export const notMade = (
  what: string,
  error: { readonly _tag: string; readonly code?: unknown },
) =>
  Effect.logError(
    `home: ${what} not made: ${typeof error.code === 'string' ? error.code : error._tag}`,
  )

/** `home`, made behind everything somebody waits for: a Recomendação or the
 * rows of a home. What runs already is not stopped, as its worker would go on
 * all the same, so who waits is behind one home at most. */
export const homeBehind = <A, E, R>(home: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const { turns, homes } = yield* ResultCache
    yield* turns.preparation().run(giveTurn)
    yield* homes.turns.preparation().run(giveTurn)
    return yield* home
  })

/** How long her taste stays the same before the rows are made once more. */
const QUIET_MS = 5000
/** For how many of those it may go on changing: some 5 minutes. */
const MOST_CHANGES = 60

/** What her rows would be computed from now. */
const homeNow = Effect.fnUntraced(function* (person: string, limit: Limit) {
  const { input, options } = yield* homeAsked(
    yield* resolvePerson(person),
    limit,
  )
  return yield* sharedKey(HOME, input, options)
})

/** Makes her rows and gives what they were computed from. */
const makeOneBehind = Effect.fnUntraced(function* (
  person: string,
  limit: Limit,
) {
  const { place } = (yield* ResultCache).homes
  return yield* place.withPermits(1)(
    homeBehind(
      Effect.gen(function* () {
        const from = yield* homeNow(person, limit)
        yield* makeHome(yield* resolvePerson(person), limit)
        return from
      }),
    ),
  )
})

/** Whether her taste stopped changing; no after `MOST_CHANGES`. */
const settled = Effect.fnUntraced(function* (person: string, limit: Limit) {
  let last = yield* homeNow(person, limit)
  for (let n = 0; n < MOST_CHANGES; n++) {
    yield* sleepWithoutHolding(QUIET_MS)
    const now = yield* homeNow(person, limit)
    if (now === last) return true
    last = now
  }
  return false
})

/** Her rows, and once more if her taste changed meanwhile, after the last
 * change: a sync writes thousands. One that never settles is left to the next
 * time she opens her home. */
const makeUntilCurrent = Effect.fnUntraced(function* (
  person: string,
  limit: Limit,
) {
  const from = yield* makeOneBehind(person, limit)
  if (from === (yield* homeNow(person, limit))) return
  if (yield* settled(person, limit)) yield* makeOneBehind(person, limit)
})

export const failureKind = (cause: Cause.Cause<unknown>) => {
  const error = Cause.squash(cause)
  if (typeof error === 'object' && error !== null && '_tag' in error)
    return { ...error, _tag: String(error._tag) }
  return { _tag: error instanceof Error ? error.name : typeof error }
}

/** Starts to make her rows and does not wait: nothing while hers are being made
 * this way, or a few minutes after they failed. It goes on when she leaves. */
const startBehind = Effect.fnUntraced(function* (person: string, limit: Limit) {
  yield* (yield* BackgroundReads).startAside(
    `home:${whoseHome(person, limit)}`,
    makeUntilCurrent(person, limit).pipe(
      Effect.as({ value: undefined, complete: true }),
      Effect.catchCause((cause) =>
        // The engine closed, or it took too long, which is told of there.
        Cause.hasInterruptsOnly(cause)
          ? Effect.interrupt
          : Effect.as(notMade('one behind the last', failureKind(cause)), {
              value: undefined,
              complete: false,
            }),
      ),
      // Its own request: she had her answer.
      Effect.provide(Run.layer),
      Effect.provideService(Timing, null),
    ),
  )
})
