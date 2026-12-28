import { Clock, Effect, Exit, Schema } from 'effect'
import { DataStore, ENGINE_AUTHOR } from '../data/DataStore.ts'
import { engineError } from '../runtime/EngineError.ts'
import {
  ACCESS_REVOKED,
  type LiveService,
  type ServiceChange,
  type ServiceConnection,
  type ServiceRead,
  type ServiceTitle,
} from '../sources/connected-service.ts'
import type { ServiceId } from '../sources/service-ids.ts'
import { SourceFailure } from '../sources/Source.ts'
import type { Connection } from '../sqlite/Sqlite.ts'
import { LEASE_MS, second, type Agreement } from './service-agreement.ts'
import type { Going } from './service-entry.ts'
import { promised } from './service-lease.ts'
import { readLimits } from './service-limits.ts'
import type { PlacedEntry } from './service-list.ts'
import { keyOf, sameWatch } from './service-titles.ts'

// A service that counts every viewing [play] (#4196): on Trakt a watch sent twice is there twice, and taking a title's watch
// out takes every one of them. So a watch goes there only when her whole history, read in the same run, has none of the
// title, and is taken out only by its own number, when it is the only one and still the one the Finder knew. In doubt
// nothing goes: a watch too many there is one click of hers, and a lost history is gone.
//
// A send whose answer was lost may still arrive. `connected-services/<slug>/<service>-plays.json` has when the last one
// went, until the service answers: before `LEASE_MS` no other play goes to that account, whoever sends it. It also has the
// titles of the last hour (`staleMs`), since a history read in that time may not have them yet: they do not go again.

type Watched = Extract<ServiceChange, { readonly change: 'watched' }>

const PLAYS_MS = 60 * 60_000

const PlaysFile = Schema.Struct({
  /** When the one with no answer went. */
  open: Schema.optionalKey(Schema.Finite),
  /** When each title went, by its IMDb number. */
  sent: Schema.Record(Schema.String, Schema.Finite),
})
const decode = Schema.decodeUnknownEffect(Schema.fromJsonString(PlaysFile))
const pathOf = (slug: string, service: ServiceId) =>
  `connected-services/${slug}/${service}-plays.json`

const readPlays = Effect.fnUntraced(function* (
  slug: string,
  service: ServiceId,
) {
  const body = yield* (yield* DataStore).read(pathOf(slug, service))
  if (body === null) return { sent: {} } satisfies typeof PlaysFile.Type
  const file = yield* Effect.mapError(decode(body), () =>
    engineError('invalid_data', 'registro de envios inválido'),
  )
  const now = yield* Clock.currentTimeMillis
  return {
    ...file,
    sent: Object.fromEntries(
      Object.entries(file.sent).filter(([, time]) => now < time + PLAYS_MS),
    ),
  }
})

/** Whether a play may still be on its way to the account. */
export const playsOnTheWay = Effect.fnUntraced(function* (
  slug: string,
  service: ServiceId,
) {
  const { open } = yield* readPlays(slug, service)
  const now = yield* Clock.currentTimeMillis
  const lastPlay = (yield* readLimits(slug, service))?.lastPlay
  return (
    (open !== undefined && now < open + LEASE_MS) ||
    // Of the connection before this one, and which title is not known.
    (lastPlay !== undefined && now < lastPlay + PLAYS_MS)
  )
})

/** The titles (IMDb) whose play went there within the hour. */
export const playedLately = (slug: string, service: ServiceId) =>
  Effect.map(
    readPlays(slug, service),
    ({ sent }): ReadonlySet<string> => new Set(Object.keys(sent)),
  )

/** Fails while a play may still be on its way there. */
export const noPlayOnTheWay = Effect.fnUntraced(function* (
  slug: string,
  service: ServiceId,
) {
  if (yield* playsOnTheWay(slug, service))
    return yield* new SourceFailure({
      reason: 'the answer to an earlier send is missing',
      transient: true,
    })
})

/** The service said no: nothing of that request was taken. */
const refused = (failure: unknown) =>
  failure instanceof SourceFailure &&
  (failure.retryAfter !== undefined ||
    /^HTTP 4(?!08)\d\d$/.test(failure.reason))

/** Runs one request that adds plays of the `titles` (IMDb) to the account. Its
 * answer is of these titles alone: a send of several requests runs each one of
 * the history by itself, and what a later one is told says nothing of it. */
export const sendingPlays = <A, E, R>(
  slug: string,
  service: ServiceId,
  titles: readonly string[],
  send: Effect.Effect<A, E, R>,
) =>
  Effect.gen(function* () {
    const store = yield* DataStore
    const path = pathOf(slug, service)
    const commit = {
      author: ENGINE_AUTHOR,
      message: `plays to ${service} ${slug}`,
    }
    const time = yield* Clock.currentTimeMillis
    const before = yield* readPlays(slug, service)
    const write = (file: typeof PlaysFile.Type) =>
      store.transactionFiles(commit, () =>
        Object.keys(file.sent).length > 0
          ? store.write(path, JSON.stringify(file) + '\n')
          : store.remove(path),
      )
    const sent = {
      ...before.sent,
      ...Object.fromEntries(titles.map((title) => [title, time])),
    }
    yield* write({ sent, open: time })
    const done = yield* Effect.exit(send)
    const taken = Exit.isSuccess(done)
      ? // With no access left, it never went.
        done.value !== null && done.value !== ACCESS_REVOKED
      : done.cause.reasons.every(
            (reason) => reason._tag === 'Fail' && refused(reason.error),
          )
        ? false
        : null
    if (taken !== null) yield* write({ sent: taken ? sent : before.sent })
    return yield* done
  })

/** The service's own write, minding the plays it adds. */
export const writeTo = (
  service: LiveService,
  slug: string,
  changes: readonly ServiceChange[],
  lease: string | undefined,
) =>
  service.write(slug, changes, lease, (titles, request) =>
    sendingPlays(slug, service.id, titles, request),
  )

/** Takes the record of her plays out as she disconnects. Trakt may answer as
 * before them for the hour, to the same account too: only that a play went is
 * kept, with its time and no title, in the limits. */
export const forgetPlays = Effect.fnUntraced(function* (
  slug: string,
  service: ServiceId,
) {
  const { open, sent } = yield* readPlays(slug, service)
  yield* (yield* DataStore).remove(pathOf(slug, service))
  const last = Math.max(open ?? 0, ...Object.values(sent))
  return last > 0 ? last : null
})

const add = (plays: Map<string, Set<Watched>>, at: string, play: Watched) =>
  plays.set(at, (plays.get(at) ?? new Set()).add(play))

const numberedAt = (show: string, { season, number }: ServiceTitle) =>
  `${show} ${season}x${number}`

/** The plays a read brought, by their place in the agreement. `numbered`: the
 * same read, each Episódio by its place in the show; `list`: hers of the
 * service, after it. */
export function playsOf(
  db: Connection,
  service: Pick<LiveService, 'numbers'>,
  read: ServiceRead,
  numbered: ServiceRead,
  list: readonly PlacedEntry[],
) {
  const { shown, shownEpisode } = db.releases()
  const plays = new Map<string, Set<Watched>>()
  const entries = new Map(list.map((entry) => [entry.key, entry]))
  for (const [i, play] of read.changes.entries()) {
    if (play.change !== 'watched') continue
    const { kind, ids, number } = play.title
    const placed = numbered.changes[i]!.title
    const entry = entries.get(keyOf(service, placed) ?? '')
    if (kind === 'film') {
      if (ids.imdb) add(plays, `watched ${shown(ids.imdb)}`, play)
      if (entry) add(plays, `watched ${shown(entry.title)}`, play)
      continue
    }
    if (number === undefined && ids.imdb)
      add(plays, `watched ${shownEpisode(ids.imdb)}`, play)
    // Trakt lacks some IMDb numbers: that Episódio may be ours at its place.
    else if (ids.imdb) add(plays, numberedAt(shown(ids.imdb), placed), play)
    const watch = entry?.watched.find((one) =>
      sameWatch(one, {
        season: placed.season ?? null,
        number: placed.number ?? null,
        at: null,
      }),
    )
    for (const id of watch?.episodes ?? [])
      add(plays, `watched ${shownEpisode(id)}`, play)
  }
  return {
    of: (place: string, position: ServiceTitle | undefined) => {
      const imdb = position?.ids.imdb
      return [
        ...new Set([
          ...(plays.get(place) ?? []),
          ...(position && imdb
            ? (plays.get(numberedAt(shown(imdb), position)) ?? [])
            : []),
        ]),
      ]
    },
  }
}

export type Plays = ReturnType<typeof playsOf>

/** What goes to a service that counts plays: with no play added twice, and
 * none taken out but the one the Finder knows. */
export function playing(
  going: readonly Going[],
  service: ServiceId,
  plays: Plays | null,
  position: (id: string) => ServiceTitle | undefined,
  /** The agreement before this read. */
  baseline: ReadonlyMap<string, Agreement>,
  onTheWay: boolean,
  /** The titles that went there and may not be in this read yet. */
  lately: ReadonlySet<string>,
): readonly Going[] {
  return going.flatMap((one): Going[] => {
    const { place, row, change } = one
    if (row.field !== 'watched') return [one]
    if (plays === null) return []
    const there = plays.of(place, position(row.id))
    if (change.change !== 'unwatched')
      return there.length === 0 &&
        !onTheWay &&
        !lately.has(change.title.ids.imdb ?? '')
        ? [one]
        : []
    const [only] = there
    if (there.length !== 1 || only?.play === undefined) return []
    // With no date to tell it by, the only one there may be one of hers.
    const known = baseline.get(place)?.dates?.[service] ?? null
    const same =
      known !== null && only.at !== null && second(only.at) === second(known)
    return same ? [{ ...one, change: { ...change, plays: [only.play] } }] : []
  })
}

/** Whether what the Finder sends goes through the sync of the services, and
 * nothing else has to. */
export const syncsAll = ({
  sendsAll,
  startSync,
}: Pick<ServiceConnection, 'sendsAll' | 'startSync'>) =>
  sendsAll === true && startSync !== undefined

/** How long a send waits for the sync that has the account. */
const WAITS = 20

/** Runs a send of its own to an account that the sync writes to as well,
 * while no sync does; fails when one takes too long. */
export const alone = <A, E, R>(
  slug: string,
  connection: ServiceConnection,
  send: Effect.Effect<A, E, R>,
) =>
  Effect.gen(function* () {
    const { startSync, endSync, connected } = connection
    if (
      !syncsAll(connection) ||
      !(yield* promised(connected && (() => connected(slug)), true))
    )
      return yield* send
    const take = Effect.gen(function* () {
      for (let i = 0; i < WAITS; i++) {
        const lease = yield* promised(() => startSync!(slug, LEASE_MS), null)
        if (lease !== null) return lease
        yield* Effect.sleep('1 second')
      }
      return yield* new SourceFailure({
        reason: 'a sync has the account',
        transient: true,
      })
    })
    return yield* Effect.acquireUseRelease(
      take,
      () => send,
      (lease) =>
        // The lease ends by itself.
        Effect.ignore(
          promised(endSync && (() => endSync(slug, lease)), undefined),
        ),
    )
  })
