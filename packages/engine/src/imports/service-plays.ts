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
import { traktTimestamp } from '../sources/Source.ts'
import { SourceFailure } from '../sources/failure.ts'
import type { Connection } from '../sqlite/Sqlite.ts'
import {
  LEASE_MS,
  second,
  type Agreement,
  type KnownPlay,
} from './service-agreement.ts'
import type { Going } from './service-entry.ts'
import { promised } from './service-lease.ts'
import { readLimits } from './service-limits.ts'
import type { PlacedEntry } from './service-list.ts'
import { keyOf, sameWatch } from './service-titles.ts'

// A service that counts every viewing [play] (#4196): on Trakt a watch sent twice is there twice, taking a title's watch out
// takes every one of them, and for an hour (`staleMs`) a list may be as before a write. In doubt nothing goes: a watch too
// many there is one click of hers, and a lost history is gone. What always holds:
//
// - Whose it is. A play is the Finder's only when it went out from here and is told from any other (`isThat`): by its number,
//   or, before a read gave it one, by the date it went with. One with no day gets the title's release date, so it goes by
//   the year of that, and only once the service took it. Every other play is hers.
// - Adding. A watch goes there only when her whole history, read in the same run, has none of the title, no earlier send is
//   without an answer (it may land until `LEASE_MS`), and none of the title went there within the hour. `sendingPlays` keeps
//   both in `connected-services/<slug>/<service>-plays.json`, whoever sends; of a connection she ended, only when the last
//   one went stays (`lastPlay` in the limits), and it holds back every title for the hour.
// - Removing. Only by its number, when it is the only one of the title and the one the Finder knew as this watch (`plays` in
//   the agreement). It is known from a whole read made while the Finder has the watch (`learnt`): what a read brings after
//   she took the watch out here was never part of it. The other plays read by then (`others`) stay, and are no new watch.
// - Undoing. The undo takes out the Finder's own and gives back hers once, by the same two rules, waits while a list may be
//   from before a send, and counts for her what stays (`service-undo.ts`).

export type Watched = Extract<ServiceChange, { readonly change: 'watched' }>

/** Whether a play there is the known one. */
export const isThat = (known: KnownPlay, { play, at }: Watched) => {
  if ('id' in known) return play === known.id
  if (at === null) return false
  if ('at' in known) return second(at) === second(known.at)
  // The IMDb and the service may differ on when it came out.
  const years = new Date(at).getUTCFullYear() - known.released
  return Math.abs(years) <= 1 && Date.parse(at) < known.time
}

/** How a watch that goes there now is known until a read has it: `released`
 * is the year the title came out. */
export const knownAs = (
  at: string | null,
  released: number | undefined,
  time: number,
): KnownPlay | null =>
  at !== null ? { at } : released === undefined ? null : { released, time }

/** What the Finder knows of the play of a watch, once a whole read has `there`
 * of its title. */
function learnt(
  row: Pick<Agreement, 'value' | 'plays'>,
  service: ServiceId,
  there: readonly Watched[],
): KnownPlay | null {
  const known = row.plays?.[service] ?? null
  const same = known && there.filter((play) => isThat(known, play))
  // Taken out here, what else is there was never the Finder's to know.
  const [only, ...others] =
    same?.length || row.value !== 'watched' ? (same ?? []) : there
  if (only === undefined) return known
  return only.play !== undefined && others.length === 0
    ? { id: only.play }
    : null
}

/** Whether what is there of its title is only what the Finder read while it
 * had the watch. */
export const isKnown = (
  { plays, others }: Pick<Agreement, 'plays' | 'others'>,
  service: ServiceId,
  there: readonly Watched[],
) => {
  const known = plays?.[service]
  const all = [...(known ? [known] : []), ...(others?.[service] ?? [])]
  return (
    there.length > 0 &&
    there.every((one) => all.some((play) => isThat(play, one)))
  )
}

/** Whether what is there of a film is only the play the Finder sent for the
 * watch she has here: by its number, which no other account has, or by the
 * noon that a day alone goes out with. */
export const isSent = (
  { at, given }: Pick<Agreement, 'at' | 'given'>,
  there: readonly Watched[],
) => {
  const [only, ...others] = there
  if (!only || others.length > 0) return false
  return at === null
    ? given !== undefined && only.play === given
    : at.length === 10 && isThat({ at: traktTimestamp(at) }, only)
}

/** The row with what a read of its title has `there`. */
export function reading(
  row: Agreement,
  service: ServiceId,
  there: readonly Watched[],
): Agreement {
  const read = knowing(row, service, learnt(row, service, there))
  const known = read.plays?.[service]
  const last = row.plays?.[service]
  // It went out with no day, and here is the number it got.
  const next =
    last && 'released' in last && known && 'id' in known
      ? { ...read, given: known.id }
      : read
  const had = next.others?.[service] ?? []
  // A read had only one of hers, and what we sent may still get there.
  const ours =
    last &&
    !('id' in last) &&
    last !== known &&
    !there.some((one) => isThat(last, one))
      ? [last]
      : []
  const all = [...(known ? [known] : []), ...ours, ...had]
  const more = [
    ...ours,
    ...there.flatMap((one) =>
      one.play === undefined || all.some((play) => isThat(play, one))
        ? []
        : [{ id: one.play }],
    ),
  ]
  return next.value !== 'watched' || more.length === 0
    ? next
    : { ...next, others: { ...next.others, [service]: [...had, ...more] } }
}

/** The row with the play that the account has for it. */
export function knowing(
  row: Agreement,
  service: ServiceId,
  known: KnownPlay | null,
): Agreement {
  if (known === null && row.plays?.[service] === undefined) return row
  const { [service]: _before, ...plays } = row.plays ?? {}
  return { ...row, plays: { ...plays, ...(known && { [service]: known }) } }
}

/** For how long a history may not have a play that went. */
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
const playsOnTheWay = Effect.fnUntraced(function* (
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

/** Whether the sync adds no play now: one may be on its way, or may have gone
 * with no record of it. */
export const holdsPlays = Effect.fnUntraced(function* (
  slug: string,
  service: ServiceId,
) {
  if (yield* playsOnTheWay(slug, service)) return true
  const at = (yield* readLimits(slug, service))?.unrecordedAt
  return at !== undefined && (yield* Clock.currentTimeMillis) < at + PLAYS_MS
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
      Object.keys(file.sent).length > 0
        ? store.write(path, JSON.stringify(file) + '\n')
        : store.remove(path)
    const sent = {
      ...before.sent,
      ...Object.fromEntries(titles.map((title) => [title, time])),
    }
    yield* store.transactionFiles(commit, () => write({ sent, open: time }))
    const done = yield* Effect.exit(send)
    const taken = Exit.isSuccess(done)
      ? // With no access left, it never went.
        done.value !== null && done.value !== ACCESS_REVOKED
      : done.cause.reasons.every(
            (reason) => reason._tag === 'Fail' && refused(reason.error),
          )
        ? false
        : null
    if (taken !== null)
      yield* store.transactionFiles(commit, () =>
        Effect.gen(function* () {
          // She disconnected meanwhile, and none of it stays on the record.
          if ((yield* readPlays(slug, service)).open !== time) return
          yield* write({ sent: taken ? sent : before.sent })
        }),
      )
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
  // With none since, the one of an earlier connection still counts.
  const before = (yield* readLimits(slug, service))?.lastPlay ?? 0
  const last = Math.max(before, open ?? 0, ...Object.values(sent))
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
    const known = row.plays?.[service]
    return known && isThat(known, only)
      ? [{ ...one, change: { ...change, plays: [only.play] } }]
      : []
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
