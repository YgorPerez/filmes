import type { OutsideEntry } from '../catalog/anime-entries.ts'
import { Clock, Effect, Layer, Schema } from 'effect'
import { DataStore, ENGINE_AUTHOR } from '../data/DataStore.ts'
import { sleepWithoutHolding } from '../data/transfer.ts'
import { resolvePerson } from '../people/people.ts'
import { childAgeOn, type Person } from '../people/Person.ts'
import { engineError } from '../runtime/EngineError.ts'
import { ownSignIn, Run } from '../runtime/Run.ts'
import {
  ACCESS_REVOKED,
  LiveServices,
  MOST_MISSING,
  type LiveService,
  type ServiceChange,
  type ServiceRead,
  type ServiceTitle,
  type SyncRecord,
  type TookBack,
} from '../sources/connected-service.ts'
import {
  beforeIsOver,
  beforePath,
  keepUnanswered,
  readBefore,
  settleTaken,
  tookBackOf,
} from '../sources/anilist-before.ts'
import { type ServiceId, SERVICE_IDS } from '../sources/service-ids.ts'
import { Sqlite } from '../sqlite/Sqlite.ts'
import {
  agreements,
  awaitingRead,
  Field,
  keep,
  LEASE_MS,
  observing,
  CLOCKS_APART_MS,
  second,
  sending,
  settled as settledRow,
  Try,
  Value,
  wrote,
  type Agreement,
  type Ledger,
  type Observation,
} from './service-agreement.ts'
import { undoOfSends, undoSends } from './mal-send.ts'
import {
  claim,
  failed,
  oneWrite,
  saveResult,
  type LeasedAccount,
} from './service-lease.ts'
import {
  agreedOf,
  byItself,
  FIELD,
  isSame,
  isWide,
  leaving,
  leftThere,
  shares,
  toldAll,
  toldBy,
} from './service-entry.ts'
import { hadOn, sentThere } from './service-had.ts'
import { changesNear, completeNear, isWithheld } from './service-near.ts'
import { positions, target } from './service-places.ts'
import {
  isThat,
  knowing,
  knownAs,
  playedLately,
  writeTo,
  type Watched,
} from './service-plays.ts'
import {
  Dates,
  readServiceList,
  readUnmatched,
  without,
} from './service-list.ts'
import { limitsOf, readLimits, weigh, writeLimits } from './service-limits.ts'
import { changeOf, numbered } from './service-titles.ts'

// Taking back what the Finder sent to a service [undo] (#4232, spec #4191). For 30 days after she connects, each send is
// written down before it goes, with what the account had there: `connected-services/<slug>/<service>-undo.json`. Undoing reads
// her whole list there again and puts back only what is still as the Finder wrote it. What is done leaves the record at
// once, so an undo cut short goes on from there in the next sync. The agreement then keeps those values from going again.
//
// A service the Finder only writes to has nothing to read: its own file says what was there, and a later change of hers
// on the site cannot be seen (`checks` in `undoOf`).

const DAY_MS = 86_400_000
/** For how long after she connects the sends can be undone. */
const UNDO_MS = 30 * DAY_MS
/** Changes in one write of an undo: what an interruption repeats. */
const AT_ONCE = 200
/** The same where it counts, and each entry takes a few slow requests: a write
 * that runs out of time says nothing of what it did. */
const COUNTS_AT_ONCE = 12
/** After this many tries that did not end it, the next ones wait: until then
 * nothing else is read or sent there. */
const TRIES = 3
/** The writes of one thing that are remembered. */
const MOST_TRIES = 20
const TRY_EVERY_MS = 6 * 60 * 60_000

const Title = Schema.Struct({
  kind: Schema.Literals(['film', 'show', 'episode']),
  ids: Schema.Record(Schema.String, Schema.String),
  season: Schema.optionalKey(Schema.Int),
  number: Schema.optionalKey(Schema.Int),
  anime: Schema.optionalKey(Schema.Literal(true)),
})
const Sent = Schema.Struct({
  /** Its place in the agreement. */
  place: Schema.String,
  field: Field.fields.field,
  title: Title,
  /** What the account had before the Finder's first write. */
  before: Schema.Struct({
    value: Value,
    at: Schema.NullOr(Schema.String),
    /** Her own score there, when it was finer than `value`. */
    exact: Schema.optionalKey(Schema.Finite),
    /** Those of its entry, on a service that only `counts`. */
    dates: Schema.optionalKey(Dates),
  }),
  /** When the first write over that went. */
  since: Schema.optionalKey(Schema.Finite),
  /** The Finder's own values since. */
  tries: Schema.Array(Try),
  /** The service has not answered the last one. */
  open: Schema.optionalKey(Schema.Literal(true)),
  /** The run of an undo that found no such title there, when the Finder had
   * taken it out: a later one looks again before it gives up. */
  missedAt: Schema.optionalKey(Schema.Finite),
  /** An undo has gone to put its title back: what is there may be of it. Kept
   * before the first write of that, and until the send leaves the record. */
  begun: Schema.optionalKey(Schema.Literal(true)),
  /** The title was not in her list there. */
  created: Schema.optionalKey(Schema.Literal(true)),
  /** The read said nothing of it, so it may have been hers. */
  unknown: Schema.optionalKey(Schema.Literal(true)),
  /** The number of the viewing it became there. */
  play: Schema.optionalKey(Schema.String),
  /** The year the title came out, for a viewing with no day. */
  released: Schema.optionalKey(Schema.Int),
})
type Sent = typeof Sent.Type
const UndoFile = Schema.Struct({
  until: Schema.Finite,
  /** She asked for it, and it has not ended. */
  running: Schema.optionalKey(Schema.Literal(true)),
  /** The agreement already holds back what she undid. */
  holding: Schema.optionalKey(Schema.Literal(true)),
  /** The tries since the last one that made any progress, and when it
   * started. */
  tried: Schema.optionalKey(
    Schema.Struct({
      times: Schema.Int,
      at: Schema.Finite,
      /** How many changes there were still to make. */
      rest: Schema.optionalKey(Schema.Int),
    }),
  ),
  /** How many sends the last undo left there. It stays once that one is over,
   * for her to read: most end after the page has answered. */
  stayed: Schema.optionalKey(Schema.Int),
  sent: Schema.Array(Sent),
  /** What the undo is doing now, on a service that can tell later what became
   * of it (`tookBack`): each send as it ends, and each change by the title it
   * is of there, with the sends it undoes. Cut short, it is told from this. */
  step: Schema.optionalKey(
    Schema.Struct({
      sent: Schema.Array(
        Schema.Struct({
          place: Schema.String,
          undone: Schema.Boolean,
          back: Schema.Struct({
            value: Value,
            at: Schema.NullOr(Schema.String),
          }),
        }),
      ),
      changes: Schema.Array(
        Schema.Struct({
          of: Schema.String,
          places: Schema.Array(Schema.String),
          /** What else the agreement has there of a title that goes whole. */
          rest: Schema.optionalKey(
            Schema.Array(Schema.Struct({ place: Schema.String, title: Title })),
          ),
        }),
      ),
    }),
  ),
})
type UndoRecord = typeof UndoFile.Type

const SUFFIX = '-undo.json'
const pathOf = (slug: string, service: ServiceId) =>
  `connected-services/${slug}/${service}${SUFFIX}`
const decode = Schema.decodeUnknownEffect(Schema.fromJsonString(UndoFile))

const readAt = Effect.fnUntraced(function* (path: string) {
  const body = yield* (yield* DataStore).read(path)
  if (body === null) return null
  return yield* Effect.mapError(decode(body), () =>
    engineError('invalid_data', 'registro de envios inválido'),
  )
})

/** The record as it is, for what an undo did there: the agreement takes that
 * also after the 30 days. */
export const readRecord = (slug: string, service: ServiceId) =>
  readAt(pathOf(slug, service))

/** The record of her sends, while its 30 days last. */
export const readUndo = Effect.fnUntraced(function* (
  slug: string,
  service: ServiceId,
) {
  const record = yield* readRecord(slug, service)
  return record && (yield* Clock.currentTimeMillis) < record.until
    ? record
    : null
})

/** Whether an undo she asked for goes on now, before anything else there. */
export const undoIsDue = (record: UndoRecord | null, now: number) =>
  record?.running === true &&
  ((record.tried?.times ?? 0) < TRIES || now >= record.tried!.at + TRY_EVERY_MS)

const write = Effect.fnUntraced(function* (
  slug: string,
  service: ServiceId,
  record: UndoRecord,
) {
  const store = yield* DataStore
  const { until, stayed = 0, sent } = record
  if (sent.length > 0 || stayed > 0)
    yield* store.write(
      pathOf(slug, service),
      // With nothing more to undo, it is over: the next send starts anew.
      JSON.stringify(sent.length > 0 ? record : { until, stayed, sent }) + '\n',
    )
  else yield* store.remove(pathOf(slug, service))
  // What an undo whose answer was lost has put back is no longer the Finder's.
  if (sent.length === 0 && service === 'anilist')
    yield* store.remove(beforePath(slug))
})

export const dropUndo = Effect.fnUntraced(function* (
  slug: string,
  service: ServiceId,
) {
  const store = yield* DataStore
  yield* store.remove(pathOf(slug, service))
  if (service === 'anilist') yield* store.remove(beforePath(slug))
})

/** The numbers of all that the Finder knows of hers on the service, for its
 * whole read to say which it hides; none where it `hides` nothing. It may ask
 * about no more than the first ones, and an undo waits for its own. */
export const knownThere = Effect.fnUntraced(function* (
  slug: string,
  { id, numbers, hides }: LiveService,
) {
  if (!hides) return []
  const base = numbers[0]!
  const listed = [
    ...(yield* readServiceList(slug, id)),
    ...(yield* readUnmatched(slug))
      .filter((one) => one.service === id)
      .map(({ entry }) => entry),
  ].filter(({ via }) => via === 'account')
  const sent = (yield* readUndo(slug, id))?.sent ?? []
  const onTheWay = [...(yield* agreements(slug)).values()].flatMap((row) => {
    const waits = row.awaiting?.[id]
    return [
      row.sent?.[id]?.ids,
      typeof waits === 'object' ? waits?.ids : undefined,
    ]
  })
  return [
    ...new Set(
      [
        ...sent.map(({ title }) => title.ids),
        ...listed.map(({ ids }) => ids),
        ...onTheWay,
      ].flatMap((ids) => ids?.[base] ?? []),
    ),
  ]
})

/** What the title is held by there: an Episódio's show or entry. */
const holderOf = ({ ids }: Pick<ServiceTitle, 'ids'>) =>
  // A later send may know more of its numbers, but never another one of these.
  ids.imdb ?? Object.entries(ids).flat().slice(0, 2).join(':')

/** A change that is about to go out. */
export interface Sending {
  readonly place: string
  readonly field: Observation['field']
  /** What the account has once it gets there. */
  readonly told: Pick<Observation, 'value' | 'at'>
  readonly title: ServiceTitle
  /** Every number the service has for it. */
  readonly ids: ServiceTitle['ids']
  readonly before: Sent['before']
  /** The year it came out, of a viewing with no day. */
  readonly released?: number | undefined
  readonly created: boolean
  readonly unknown: boolean
}

/** Writes down what goes out at `time`, inside the write that comes before
 * the send. `since`: when she connected. */
export const noteSends = Effect.fnUntraced(function* (
  slug: string,
  service: Pick<LiveService, 'id' | 'read' | 'counts' | 'oneEntry'>,
  since: number,
  sends: readonly Sending[],
  time: number,
) {
  const { id } = service
  const until = since + UNDO_MS
  if (time >= until) return yield* dropUndo(slug, id)
  const record = (yield* readUndo(slug, id)) ?? { until, sent: [] }
  // Taken out, and there again by her: what it had before is over, and the undo
  // goes back to what she has made.
  const again = new Set(
    service.oneEntry
      ? sends.flatMap(({ title, ids, created }) =>
          created ? [] : [holderOf({ ids: { ...ids, ...title.ids } })],
        )
      : [],
  )
  const over = new Set(
    [...Map.groupBy(record.sent, ({ title }) => holderOf(title))]
      .filter(
        ([holder, all]) =>
          again.has(holder) &&
          isTakenOut(all) &&
          !all.some(({ begun }) => begun),
      )
      .flatMap(([, all]) => all),
  )
  const standing = record.sent.filter((one) => !over.has(one))
  const sent = new Map(standing.map((one) => [one.place, one]))
  const created = new Set(
    standing.flatMap((one) => (one.created ? [holderOf(one.title)] : [])),
  )
  /** Whether an episode of the Finder's is in it: with the last one, what she
   * watches is finished there, and that is no change of hers. */
  const gaveEpisode = (holder: string) =>
    standing.some(
      (one) =>
        one.field === 'watched' &&
        one.tries.at(-1)?.value === 'watched' &&
        holderOf(one.title) === holder,
    )
  for (const sending of sends) {
    const { place, field, told, title, ids, before, released, ...is } = sending
    // The undo is under way: what she changes from then on stays there.
    if (record.holding) {
      sent.delete(place)
      continue
    }
    const { value, at } = told
    const known = sent.get(place)
    // Another value there by now is hers: that is what an undo puts back.
    const same =
      known &&
      (service.read === null ||
        (known.before.value === before.value &&
          known.before.exact === before.exact) ||
        (before.exact === undefined &&
          known.tries.some((one) => one.value === before.value)) ||
        (service.counts === true &&
          field === 'state' &&
          before.value === 'completed' &&
          known.tries.at(-1)?.value === 'watching' &&
          gaveEpisode(holderOf(known.title))))
    const { kind, season, number, anime } = title
    const named = {
      kind,
      ids: { ...ids, ...title.ids },
      ...(season !== undefined && { season }),
      ...(number !== undefined && { number }),
      ...(anime && { anime }),
    }
    sent.set(place, {
      ...(same
        ? // A removal does not change which one it was.
          value === 'watched'
          ? without(known, 'play')
          : known
        : {
            place,
            field,
            before,
            since: time,
            ...((is.created || created.has(holderOf(named))) && {
              created: true as const,
            }),
            ...(is.unknown && { unknown: true as const }),
          }),
      title: named,
      ...(released !== undefined && { released }),
      tries: [
        ...(same ? known.tries : [])
          .filter(
            (one) =>
              // Its dates are of one of the times it went, whichever landed.
              service.counts || one.value !== value || one.at !== at,
          )
          .slice(-MOST_TRIES),
        { value, at, time },
      ],
      open: true,
    })
  }
  yield* write(slug, id, { ...record, sent: [...sent.values()] })
})

/** The service answered the send of `time`: `refused` never got there. */
export const closeSends = Effect.fnUntraced(function* (
  slug: string,
  service: ServiceId,
  time: number,
  refused: ReadonlySet<string>,
) {
  const record = yield* readUndo(slug, service)
  if (record === null) return
  yield* write(slug, service, {
    ...record,
    sent: record.sent.flatMap((one): Sent[] => {
      if (one.tries.at(-1)?.time !== time) return [one]
      const { open: _open, ...answered } = one
      if (!refused.has(one.place)) return [answered]
      // An earlier one that was just the same did not get there either.
      const last = one.tries.at(-1)!
      const tries = one.tries.filter(
        ({ value, at }) => value !== last.value || at !== last.at,
      )
      return tries.length > 0 ? [{ ...answered, tries }] : []
    }),
  })
})

/** Keeps the number that each viewing with no day has, once a whole read of
 * the account has it: from then on no other one passes for it. */
export const notePlays = Effect.fnUntraced(function* (
  slug: string,
  service: ServiceId,
  read: ServiceRead,
) {
  const record = yield* readUndo(slug, service)
  if (record === null) return
  let some = false
  const sent = record.sent.map((one) => {
    if (one.play !== undefined || one.tries.at(-1)?.at !== null) return one
    const play = ownPlay(one, read)
    some ||= play !== null
    return play === null ? one : { ...one, play }
  })
  if (some) yield* write(slug, service, { ...record, sent })
})

// Undoing

export const playsThere = (
  { title }: Pick<Sent, 'title'>,
  read: ServiceRead,
): readonly Watched[] =>
  changesNear(read, title).flatMap((one) =>
    one.change === 'watched' && isSame(one.title, title) ? [one] : [],
  )

/** The one viewing there, when the Finder wrote it. */
const ownPlay = (one: Sent, read: ServiceRead) => {
  const [only, ...others] = playsThere(one, read)
  if (!only?.play || others.length > 0 || one.unknown) return null
  const ours = one.play
    ? [{ id: one.play }]
    : one.tries.flatMap(({ value, at, time }) => {
        // One with no day is known only once the service took it.
        const known =
          value === 'watched' && (at !== null || !one.open)
            ? knownAs(at, one.released, time)
            : null
        return known ? [known] : []
      })
  return ours.some((known) => isThat(known, only)) ? only.play : null
}

/** The same of a title that has some viewing there. */
function playVerdict(
  one: Sent,
  read: ServiceRead,
  /** The read may be from before the last send. */
  early: boolean,
  lately: ReadonlySet<string>,
) {
  const { before, title } = one
  const { at } = before
  const there = playsThere(one, read)
  const back = at === null ? [] : there.filter((play) => isThat({ at }, play))
  // As it was, whoever put it there.
  if (back.length > 0 && back.length === there.length)
    return early ? 'wait' : 'done'
  if (ownPlay(one, read) !== null)
    // Hers goes back in its place, once: this read may be from before that.
    return before.value === 'watched' && lately.has(title.ids['imdb'] ?? '')
      ? 'wait'
      : 'revert'
  if (back.length > 0) return early ? 'wait' : 'done'
  return 'leave'
}

/** Where a service only `counts`, the last episode of the title that it has,
 * and the one the Finder left it at; null when the Finder moved none. */
const countsOf = (sent: readonly Sent[], read: ServiceRead) => {
  const own = sent.flatMap(({ field, title, tries }) =>
    field === 'watched' && title.number !== undefined
      ? [{ number: title.number, seen: tries.at(-1)?.value === 'watched' }]
      : [],
  )
  if (own.length === 0) return null
  const seen = own.flatMap((one) => (one.seen ? [one.number] : []))
  return {
    has: Math.max(
      0,
      ...changesNear(read, sent[0]!.title).flatMap(({ change, title }) =>
        change === 'watched' && shares(title, sent[0]!.title)
          ? [title.number ?? 0]
          : [],
      ),
    ),
    left:
      seen.length > 0
        ? Math.max(...seen)
        : Math.min(...own.map(({ number }) => number)) - 1,
  }
}

/** The entry of the title, by a read of a service that only counts. */
const knownIn = (read: ServiceRead, [first]: readonly Sent[]) => {
  const changes = changesNear(read, first!.title).filter(({ title }) =>
    shares(title, first!.title),
  )
  return {
    agreed: agreedOf(changes),
    dates: changes.find(({ dates }) => dates !== undefined)?.dates,
  }
}

const DATES = ['started', 'progressed', 'finished'] as const

/** Whether the service itself dated it, as one of the writes got there. */
const isMoment = (tries: readonly Try[], at: string) =>
  tries.some(
    ({ time }) =>
      Date.parse(at) >= time - CLOCKS_APART_MS &&
      Date.parse(at) <= time + LEASE_MS,
  )

/** The dates that the entry had before the send, of the ones there now by a
 * write of the Finder's. Another one she put there. */
const datesBack = (
  { before }: Sent,
  sent: readonly Sent[],
  now: ServiceChange['dates'],
) => {
  const { dates: was } = before
  if (!was || !now) return undefined
  const tries = sent.flatMap((one) => one.tries)
  const isOurs = (at: string) =>
    isMoment(tries, at) || tries.some((one) => isDate(at, one.at))
  // Taking an episode out clears its day, which nobody does by hand.
  const cleared = tries.some(({ value }) => value === null)
  return Object.fromEntries(
    DATES.flatMap((name) => {
      const at = now[name]
      return (at ? isOurs(at) : name === 'progressed' && cleared)
        ? [[name, was[name]]]
        : []
    }),
  )
}

const isDate = (at: string | null, other: string | null | undefined) =>
  at !== null && other != null && second(at) === second(other)

/** What to do with each send: put back what was there, count it as undone,
 * leave what is there now, or ask again in a moment. */
function verdictOf(
  one: Sent,
  read: ServiceRead | null,
  now: number,
  {
    plays,
    staleMs = 0,
    entryDates,
    counts,
    takeBack,
  }: Pick<
    LiveService,
    'plays' | 'staleMs' | 'entryDates' | 'counts' | 'takeBack'
  >,
  /** All that went to the title. */
  wrotes: readonly Try[],
  /** The titles whose play went there and may not be in this read yet. */
  lately: ReadonlySet<string>,
) {
  if (read === null) return 'revert'
  const { title, before, tries, field } = one
  const there = changesNear(read, title).filter(
    (change) => FIELD[change.change] === field && isSame(change.title, title),
  )
  // A write nobody answered may still land.
  const late = one.open && now < (tries.at(-1)?.time ?? 0) + LEASE_MS
  // Whether it is there will not be known later either.
  if (there.length === 0 && !toldAll(read, title))
    return late ? 'wait' : 'leave'
  const has = there.length > 0 ? there.map(toldBy) : [{ value: null, at: null }]
  // Or the read may be from before it.
  const stale = now < (tries.at(-1)?.time ?? 0) + staleMs
  if (plays && field === 'watched' && there.length > 0)
    return playVerdict(one, read, late || stale, lately)
  // The same step of ours, and not her own score: the Finder wrote over it.
  const other = there.some(
    (change) =>
      change.change === 'rated' &&
      before.exact !== undefined &&
      change.exact !== before.exact,
  )
  if (!other && has.every(({ value }) => value === before.value))
    return late || stale ? 'wait' : 'done'
  // It has been put back already, and a second one would count twice.
  if (
    plays &&
    field === 'watched' &&
    there.length === 0 &&
    lately.has(title.ids['imdb'] ?? '')
  )
    return 'wait'
  // One between two of ours is hers.
  if (there.some((change) => change.change === 'rated' && change.exact))
    return 'leave'
  // What the Finder's own watch started or ended is as the Finder left it, until
  // she edits the entry.
  const byWatch = ({ value, at }: Told) =>
    (value === 'completed' || value === 'watching') &&
    (tries.at(-1)?.value === 'watching' || tries.at(-1)?.value === null) &&
    at !== null &&
    Date.parse(at) <=
      Math.max(...wrotes.map(({ time }) => time)) + CLOCKS_APART_MS
  return !one.unknown &&
    has.every((value) =>
      (counts || takeBack) && field !== 'watched'
        ? // Such an entry has one date for all of it, which any save moves.
          // And with the last episode, what she watches is finished.
          wrote(tries, field, { ...value, at: null }) ||
          (takeBack
            ? byWatch(value)
            : value.value === 'completed' &&
              wrote(tries, field, { value: 'watching', at: null }))
        : wrote(tries, field, value, entryDates) ||
          // The last episode has the end that the entry had, or the moment of
          // any write of ours to it.
          (counts &&
            value.at !== null &&
            (isDate(value.at, before.dates?.finished) ||
              isMoment(wrotes, value.at)) &&
            wrote(tries, field, { ...value, at: null })),
    )
    ? 'revert'
    : 'leave'
}

type Verdict = ReturnType<typeof verdictOf>
type Judged = readonly (readonly [one: Sent, is: Verdict])[]
type Told = Pick<Observation, 'value' | 'at'>

/** A send whose undoing ends with this step, and what is there after it. */
interface Undoing {
  readonly one: Sent
  readonly undone: boolean
  readonly back: Told
  /** Something of its title goes with the step. */
  readonly goes?: boolean
}

interface Step {
  readonly sent: readonly Undoing[]
  /** What goes, and the sends that each one undoes. */
  readonly changes: ReadonlyMap<ServiceChange, readonly string[]>
  /** The titles that are out of the account, whole, once it is over, each by
   * the change that takes it; null when an earlier try already did. */
  readonly out?: readonly Out[]
}
interface Out {
  readonly title: ServiceTitle
  readonly by: ServiceChange | null
}
/** A row of the agreement, and what it is of there. */
interface Rest {
  readonly place: string
  readonly title: ServiceTitle
}

const NO_STEP: Step = { changes: new Map(), sent: [] }

/** What the account has of the title besides what the Finder sent. */
const othersOf = (sent: readonly Sent[], read: ServiceRead | null) =>
  read &&
  changesNear(read, sent[0]!.title).filter(
    ({ change, title }) =>
      shares(title, sent[0]!.title) &&
      !sent.some(
        (one) => one.field === FIELD[change] && isSame(title, one.title),
      ),
  )

const takenOut = ({ kind, ids, anime }: ServiceTitle): ServiceChange => ({
  change: 'unlisted',
  title: {
    kind: kind === 'film' ? 'film' : 'show',
    ids,
    ...(anime && { anime }),
  },
})

const backOf = ({ before, field, title }: Sent) =>
  changeOf({ ...before, field }, title)

/** The same where each state is a list of its own: the title leaves the one
 * the Finder put it in, and an entry from before the Finder's is hers. */
const listedBack = (one: Sent, read: ServiceRead | null) => {
  const back = backOf(one)
  if (one.field !== 'state') return back
  const there = (read ? changesNear(read, one.title) : []).find(
    (change) => change.change === 'state' && isSame(change.title, one.title),
  )
  if (there?.change !== 'state')
    return leaving(
      back,
      one.tries.map(({ value }) => value),
    )
  const { state, at } = there
  const since = one.tries.find(({ value }) => value === state)?.time
  const ours =
    since !== undefined &&
    at !== null &&
    Date.parse(at) >= since - CLOCKS_APART_MS
  // Back to Larguei, the entry the Finder put on the watchlist goes too.
  return back.change === 'state' && back.state === 'left' && ours
    ? { ...back, leaves: [state] }
    : leaving(back, [state])
}

/** Each thing of the title goes back alone. With nothing of hers left in a
 * title the Finder put there, the title goes too. */
function pieces(
  judged: Judged,
  read: ServiceRead | null,
  { plays, states }: Pick<LiveService, 'plays' | 'states'>,
): Step['changes'] {
  const sent = judged.map(([one]) => one)
  const changes = new Map<ServiceChange, readonly string[]>()
  for (const [one, is] of judged)
    if (is === 'revert') {
      const back = states ? listedBack(one, read) : backOf(one)
      const own = plays && read && one.field === 'watched'
      const play = own ? ownPlay(one, read) : null
      if (play !== null)
        changes.set(
          { change: 'unwatched', title: one.title, plays: [play] },
          back.change === 'unwatched' ? [one.place] : [],
        )
      if (!own || back.change !== 'unwatched') changes.set(back, [one.place])
    }
  const [first] = sent
  if (
    first?.created &&
    (first.title.kind !== 'episode' || first.title.number !== undefined) &&
    judged.every(([, is]) => is === 'revert' || is === 'done')
  ) {
    const others = othersOf(sent, read)
    const listed = sent.some(({ field }) => field === 'state')
    if (others === null ? !listed : others.length > 0 && others.every(byItself))
      changes.set(takenOut(first.title), [])
  }
  return changes
}

/** The same where a title is one entry (`service-entry.ts`): what cannot go
 * back without something of hers stays as it is. */
function entry(
  judged: Judged,
  read: ServiceRead | null,
  { counts, takeBack }: Pick<LiveService, 'counts' | 'takeBack'>,
): Pick<Step, 'changes' | 'out'> & { back: ReadonlyMap<string, Told> } {
  const sent = judged.map(([one]) => one)
  // The oldest first: its dates are from before any write of the Finder's.
  const reverts = judged
    .flatMap(([one, is]) => (is === 'revert' ? [one] : []))
    .toSorted((a, b) => (a.since ?? 0) - (b.since ?? 0))
  const known = read && counts ? knownIn(read, sent) : null
  const changes = new Map<ServiceChange, readonly string[]>()
  const back = new Map<string, Told>()
  const backThere = (one: Sent, value = one.before.value) => {
    // One that is made again gets all that the entry had.
    const dates =
      known &&
      (known.agreed === null
        ? one.before.dates
        : datesBack(one, sent, known.dates))
    return {
      ...backOf({ ...one, before: { ...one.before, value } }),
      ...(dates && { dates }),
    }
  }
  const undo = (
    one: Sent,
    change: ServiceChange = backThere(one),
    told: Told = one.before,
  ) => {
    changes.set(change, [...(changes.get(change) ?? []), one.place])
    back.set(one.place, told)
  }
  /** Each with the entry that it goes by, where the service only counts. */
  const based = () => ({
    changes: known
      ? new Map(
          [...changes].map(([change, places]) => [
            { ...change, agreed: known.agreed },
            places,
          ]),
        )
      : changes,
    back,
  })
  const [first] = sent
  // Its episodes out by now, an entry the Finder put there is still there.
  const empty = known !== null && first?.created === true
  if (first === undefined || (reverts.length === 0 && !empty)) return based()
  const others = othersOf(sent, read) ?? []
  // A service that is never read has only her file to go by, and she is told so.
  const left = leftThere(read, [first.title], sent)
  const clean =
    (read === null ||
      (left !== null && Object.values(left).every((is) => !is))) &&
    judged.every(([, is]) => is === 'revert' || is === 'done')
  const film = first.title.kind === 'film'
  // Only when all of it is known, and all of it came from the Finder.
  if (
    first.created &&
    clean &&
    sent.every(
      ({ before, field }) =>
        before.value === null ||
        // What the entry got by itself as the Finder put it there.
        (counts && field === 'state' && before.value === 'watching'),
    )
  ) {
    // The episodes too: Simkl gives them back to a title that returns.
    for (const one of reverts) if (one.title.kind === 'episode') undo(one)
    const out = takenOut(first.title)
    changes.set(out, [])
    for (const one of reverts) if (!back.has(one.place)) undo(one, out)
    const all = based()
    const by = [...all.changes.keys()].find(
      ({ change }) => change === out.change,
    )
    return { ...all, out: [{ title: first.title, by: by! }] }
  }
  // An entry the Finder took out goes back whole.
  const isGone =
    read !== null &&
    !changesNear(read, first.title).some(({ title }) =>
      shares(title, first.title),
    )
  if (takeBack && (film || isGone)) {
    for (const one of reverts) undo(one)
    return based()
  }
  const state = reverts.find(({ field }) => field === 'state')
  const was = state?.before.value
  const hasWatch =
    others.some(({ change }) => change === 'watched') ||
    judged.some(
      ([{ field, before, title }, is]) =>
        field === 'watched' &&
        title.kind === 'episode' &&
        (is === 'leave' || before.value === 'watched'),
    )
  for (const one of reverts) {
    const { field, before } = one
    if (field === 'rated' || (field === 'watched' && !film)) undo(one)
    else if (field === 'watched' && before.value !== null) undo(one)
    else if (field === 'state' && !film) {
      if (was === 'paused' || was === 'left' || was === 'watching') undo(one)
      else if (takeBack && was === 'completed') undo(one)
      else if (was === 'planned' && !hasWatch) undo(one)
      else if (was === 'completed' && counts) {
        // A watch of the Finder's finished it, and leaves with this undo.
        const given = reverts.some(
          (other) => other.field === 'watched' && other.before.value === null,
        )
        const told = { value: 'watching' as const, at: null }
        // Only with all of its episodes, which the write sees to.
        if (given) undo(one, backThere(one, told.value), told)
        else undo(one)
      } else if (
        was === null &&
        hasWatch &&
        one.tries.at(-1)?.value !== 'planned'
      ) {
        // Without it, hers is a show she watches.
        const told = { value: 'watching' as const, at: null }
        undo(one, changeOf({ ...told, field }, one.title), told)
      }
    }
  }
  // A film leaves `completed` for the list it was in, with its watch.
  if (film && state && clean && (was === 'planned' || was === 'left')) {
    const change = backThere(state)
    undo(state, change)
    for (const one of reverts)
      if (one.field === 'watched' && one.before.value === null)
        undo(one, change)
  }
  // And comes back to `completed` with its watch.
  if (film && state && known && was === 'completed')
    for (const [change, places] of changes)
      if (change.change === 'watched') {
        changes.set(change, [...places, state.place])
        back.set(state.place, state.before)
      }
  return based()
}

/** Whether the Finder took all of the title out, by the last send of each thing
 * of it, and every one of those was answered. */
const isTakenOut = (sent: readonly Sent[]) =>
  sent.some(({ field }) => field === 'state') &&
  sent.every(({ tries, open }) => !open && tries.at(-1)?.value === null)

/** Whether the read has the title. A film she has only paused has nothing to
 * tell but that it is there. */
const isThere = ({ title }: Sent, read: ServiceRead) =>
  [
    ...changesNear(read, title).map((change) => change.title),
    ...completeNear(read, title),
  ].some((other) => shares(other, title))

/** Whether she made the title again after the Finder took it out: it is there,
 * and no undo has begun to put it back. All of that one is hers. */
const isRemade = (
  service: LiveService,
  sent: readonly Sent[],
  read: ServiceRead,
) =>
  service.oneEntry === true &&
  isTakenOut(sent) &&
  !sent.some(({ begun }) => begun) &&
  isThere(sent[0]!, read)

/** Whether an undo that was cut short put the title back, and not yet in the
 * list it was in: the service gave it one by itself. */
const isHalfBack = (one: Sent, read: ServiceRead | null) =>
  one.begun === true &&
  one.field === 'state' &&
  one.tries.at(-1)?.value === null &&
  read !== null &&
  changesNear(read, one.title).some(
    (change) => byItself(change) && isSame(change.title, one.title),
  )

/** Whether an undo that was cut short has taken the title out, whole. */
const isOut = (
  service: LiveService,
  sent: readonly Sent[],
  read: ServiceRead | null,
) =>
  service.oneEntry === true &&
  read !== null &&
  sent.some(({ created }) => created) &&
  sent.some(({ begun }) => begun) &&
  toldAll(read, sent[0]!.title) &&
  !isThere(sent[0]!, read)

/** The sends of one title, whole. */
function stepOf(
  service: LiveService,
  sent: readonly Sent[],
  read: ServiceRead | null,
  now: number,
  lately: ReadonlySet<string>,
): { step: Step; waits: boolean } {
  if (read && isRemade(service, sent, read))
    return {
      waits: false,
      step: {
        changes: new Map(),
        sent: sent.map((one) => ({ one, undone: false, back: one.before })),
      },
    }
  const { title } = sent[0]!
  const count = service.counts && read ? countsOf(sent, read) : null
  // Another number there by now is hers, and so is the state it goes with.
  const moved = count !== null && count.has !== count.left
  const dates = service.counts && read ? knownIn(read, sent).dates : undefined
  /** The value is back, and not a date that the Finder left on the entry. */
  const isRedated = (one: Sent) =>
    !one.unknown &&
    Object.entries(datesBack(one, sent, dates) ?? {}).some(
      ([name, at]) => at !== dates![name as (typeof DATES)[number]],
    )
  const wrotes = sent.flatMap(({ tries }) => tries)
  const verdicts = sent.map(
    (one) => [one, verdictOf(one, read, now, service, wrotes, lately)] as const,
  )
  // With something else in it by now, the list it is in is hers too.
  const isEdited =
    verdicts.some(([{ field }, by]) => field !== 'state' && by === 'leave') ||
    othersOf(sent, read)?.length !== 0
  const judged = verdicts.map(([one, by]) => {
    const is =
      (!moved && by === 'done' && isRedated(one)) ||
      (by === 'leave' && !isEdited && isHalfBack(one, read))
        ? 'revert'
        : by
    return [
      one,
      moved && is === 'revert' && one.field !== 'rated' ? 'leave' : is,
    ] as const
  })
  // One of them may still land: the title is undone as a whole, once it is known.
  if (judged.some(([, is]) => is === 'wait'))
    return { waits: true, step: NO_STEP }
  /** Hers by value may be another one by the service's own record, which has
   * the last word on her score (`LiveService.takeBack`). */
  const asked = judged.map(([one, is]) =>
    service.takeBack && one.field === 'rated' && is === 'done'
      ? ([one, 'revert'] as const)
      : ([one, is] as const),
  )
  const { changes, back, out } = service.oneEntry
    ? entry(asked, read, service)
    : { changes: pieces(judged, read, service), back: null }
  const done = new Set(
    judged.flatMap(([one, is]) => (is === 'done' ? [one.place] : [])),
  )
  return {
    waits: false,
    step: {
      // Refused, one that was there already is no less undone.
      changes: new Map(
        [...changes].map(([change, places]) => [
          change,
          places.filter((place) => !done.has(place)),
        ]),
      ),
      sent: judged.map(([one, is]) => ({
        one,
        undone:
          is === 'done' || (is === 'revert' && (back?.has(one.place) ?? true)),
        back: back?.get(one.place) ?? one.before,
        goes: changes.size > 0,
      })),
      out: out ?? (isOut(service, sent, read) ? [{ title, by: null }] : []),
    },
  }
}

const stepsOf = (all: readonly Step[], atOnce: number) => {
  const steps: Step[] = []
  for (const step of all) {
    const last = steps.at(-1)
    if (last && last.changes.size + step.changes.size <= atOnce)
      steps[steps.length - 1] = {
        sent: [...last.sent, ...step.sent],
        changes: new Map([...last.changes, ...step.changes]),
        out: [...(last.out ?? []), ...(step.out ?? [])],
      }
    else steps.push(step)
  }
  return steps
}

/** Nothing the account does not have goes there after an undo, but what
 * changes from now on. What went out while she asked is held too. */
const hold = (ledger: Ledger, service: ServiceId, record: UndoRecord) => {
  const sent = new Set(record.sent.map(({ place }) => place))
  for (const [place, row] of ledger) {
    const has = row.held !== undefined && service in row.held
    if (
      record.holding
        ? sent.has(place) && !has
        : sent.has(place) || (row.observed[service] ?? null) !== row.value
    )
      ledger.set(place, {
        ...row,
        held: { ...row.held, [service]: row.value },
      })
  }
}

/** The title of it there, by the service's own number. */
const ownNumber = (
  { numbers }: Pick<LiveService, 'numbers'>,
  { ids }: Pick<ServiceTitle, 'ids'>,
) => ids[numbers[0]!] ?? ''

type Base = Pick<LiveService, 'id' | 'numbers' | 'read'>

/** What else the agreement has on the service of the titles that go whole, as
 * the state one got there by itself: it leaves with them, and that is no
 * removal of hers. */
const restOf = Effect.fnUntraced(function* (
  slug: string,
  service: LiveService,
  sent: Step['sent'],
  out: readonly Out[],
) {
  if (out.length === 0) return []
  const all = yield* agreements(slug)
  const { places, anime } = yield* (yield* Sqlite).read((db) =>
    positions(db, all),
  )
  const imdbOf = ({ id }: Observation) => places.get(id)?.ids.imdb ?? id
  const own = new Set(sent.map(({ one }) => one.place))
  const holders = new Set(
    [...own].flatMap((place) => {
      const row = all.get(place)
      return row ? [imdbOf(row)] : []
    }),
  )
  const mapped = new Map<string, readonly OutsideEntry[]>()
  const rest: (Rest & Pick<Out, 'by'>)[] = []
  for (const [place, row] of all) {
    if (row.observed[service.id] == null) continue
    if (own.has(place) || !holders.has(imdbOf(row))) continue
    const title = yield* target(service, row, places, mapped, anime)
    const from = title && out.find((one) => shares(one.title, title))
    if (from) rest.push({ place, title, by: from.by })
  }
  return rest
})

/** Puts in the agreement what each send of an undo left there, inside a write of
 * the store. Those that were `refused` left nothing. */
const tellUndone = Effect.fnUntraced(function* (
  slug: string,
  service: Base,
  sent: Step['sent'],
  refused: ReadonlySet<string>,
  notas: ReadonlyMap<string, number | null> | undefined,
  rest: readonly Rest[],
  time: number,
) {
  const { id } = service
  const ledger = yield* agreements(slug)
  const leaves = (row: Agreement, title: ServiceTitle, back: Told) => ({
    ...settledRow(row, id),
    ...(service.read && {
      awaiting: awaitingRead(row, id, title, {}, time),
    }),
    ...observing(row, id, back),
  })
  for (const { place, title } of rest) {
    const row = ledger.get(place)
    if (!row) continue
    const out = leaves(row, title, { value: null, at: null })
    // One that the two agreed on (`hold` leaves it) does not go there again.
    ledger.set(
      place,
      row.value === row.observed[id]
        ? { ...out, held: { ...row.held, [id]: row.value } }
        : out,
    )
  }
  for (const { one, undone, back } of sent) {
    /** The Nota the title has there now, when the undo wrote one. */
    const nota =
      one.field === 'rated'
        ? notas?.get(ownNumber(service, one.title))
        : undefined
    const row = ledger.get(one.place)
    const isUndone = undone && !refused.has(one.place)
    if (!row || (nota === undefined && !isUndone)) continue
    ledger.set(
      one.place,
      leaves(
        row,
        one.title,
        nota === undefined ? back : { ...back, value: nota },
      ),
    )
  }
  yield* keep(slug, ledger)
})

/** What the step under way did, by what the service says of each title. */
const doneOf = (
  service: Base,
  { sent, step }: UndoRecord,
  did: ReadonlyMap<string, TookBack>,
) => {
  const byTitle = Map.groupBy(step?.changes ?? [], ({ of }) => of)
  const refused = new Set<string>()
  const notas = new Map<string, number | null>()
  const rest: Rest[] = []
  let also = 0
  for (const [of, { left, stayed, nota }] of did) {
    for (const at of left)
      for (const place of byTitle.get(of)?.[at]?.places ?? [])
        refused.add(place)
    for (const [at, change] of (byTitle.get(of) ?? []).entries())
      if (!left.includes(at)) rest.push(...(change.rest ?? []))
    if (nota !== undefined) notas.set(of, nota)
    also += stayed
  }
  const sends = new Map(sent.map((one) => [one.place, one]))
  return {
    sent: (step?.sent ?? []).flatMap(({ place, undone, back }) => {
      const one = sends.get(place)
      return one && did.has(ownNumber(service, one.title))
        ? [{ one, undone, back }]
        : []
    }),
    refused,
    notas,
    rest,
    also,
  }
}

/** Ends a step of an undo in the agreement: what each send left there, but for
 * the places it was `refused`. The service's own record of it goes in the same
 * write, and never before. `settled`: of a step that was cut short, the titles
 * it did. */
const endStep = Effect.fnUntraced(function* (
  slug: string,
  account: LeasedAccount,
  previous: SyncRecord,
  sent: Step['sent'],
  refused: ReadonlySet<string>,
  notas: ReadonlyMap<string, number | null> | undefined,
  rest: readonly Rest[],
  also: number,
  time: number,
  settled?: ReadonlySet<string>,
) {
  const { service } = account
  const { id } = service
  const undone = sent.filter(
    ({ one, undone: is }) => is && !refused.has(one.place),
  )
  const left = sent.length - undone.length + also
  const over = new Set(sent.map(({ one }) => one.place))
  const kept = yield* saveResult(
    slug,
    account,
    previous,
    oneWrite({ author: ENGINE_AUTHOR, message: `undo ${id} ${slug}` }, () =>
      Effect.gen(function* () {
        yield* tellUndone(slug, service, sent, refused, notas, rest, time)
        if (id === 'anilist') yield* settleTaken(slug, settled ?? new Set())
        const now = yield* readRecord(slug, id)
        if (!now) return
        // It was only waiting to be told: there is no more undoing.
        if (settled && (yield* Clock.currentTimeMillis) >= now.until)
          return yield* dropUndo(slug, id)
        const { step: _step, ...record } = now
        yield* write(slug, id, {
          ...record,
          stayed: (now.stayed ?? 0) + left,
          sent: now.sent.filter(({ place }) => !over.has(place)),
        })
      }),
    ),
  )
  return kept ? { undone: undone.length, left } : null
})

/** Puts in the agreement what the step of an undo that was cut short did there
 * all the same. Before any read of the account is compared: a score that the
 * undo put back would be an edit of hers. The rest of the step is still to be
 * undone. Null when the account does not say, or is no longer hers. */
export const settleStep = Effect.fnUntraced(function* (
  slug: string,
  account: LeasedAccount,
) {
  const { service, lease, previous } = account
  const record = yield* readRecord(slug, service.id)
  if (!record?.step || !service.tookBack) return { undone: 0, left: 0 }
  const titles = new Set(record.step.changes.map(({ of }) => of))
  const did = yield* service.tookBack(slug, [...titles], lease)
  if (did === null || did === ACCESS_REVOKED) return null
  const { sent, refused, notas, rest, also } = doneOf(service, record, did)
  return yield* endStep(
    slug,
    account,
    previous,
    sent,
    refused,
    notas,
    rest,
    also,
    yield* Clock.currentTimeMillis,
    new Set(did.keys()),
  )
})

/** Takes the next steps of an undo she asked for, under the lease of the
 * run. `over` once it has ended. */
export const continueUndo = Effect.fnUntraced(function* (
  person: Person,
  account: LeasedAccount,
) {
  const { slug } = person
  const { service, lease } = account
  const { id, read } = service
  const now = yield* Clock.currentTimeMillis
  const previous = { ...account.previous, triedAt: now }
  const commit = { author: ENGINE_AUTHOR, message: `undo ${id} ${slug}` }
  let done = 0
  let left = 0
  const ended = (over: boolean) => ({ over, undone: done, left })
  const started = yield* saveResult(
    slug,
    account,
    previous,
    oneWrite(commit, () =>
      Effect.gen(function* () {
        const record = yield* readUndo(slug, id)
        if (!record?.sent.length) return
        const ledger = yield* agreements(slug)
        hold(ledger, id, record)
        yield* keep(slug, ledger)
        yield* write(slug, id, {
          ...record,
          running: true,
          holding: true,
          tried: {
            ...record.tried,
            times: (record.tried?.times ?? 0) + 1,
            at: now,
          },
        })
      }),
    ),
  )
  if (!started) return ended(false)
  const cut = yield* settleStep(slug, { ...account, previous }).pipe(
    Effect.catchTag('SourceFailure', (failure) =>
      failed(slug, account, 'read', failure),
    ),
  )
  if (cut === null) return ended(false)
  done += cut.undone
  left += cut.left
  if (!(yield* readUndo(slug, id))?.sent.length) return ended(true)
  /** What is left to undo, by what the account has now; null when that is not
   * known. */
  const look = Effect.fnUntraced(function* () {
    const known = read ? yield* knownThere(slug, service) : []
    const there = read
      ? yield* read(slug, null, lease, known).pipe(
          Effect.catchTag('SourceFailure', (failure) =>
            failed(slug, account, 'read', failure),
          ),
        )
      : undefined
    if (there === null || there === ACCESS_REVOKED) return null
    // What did not come is not known to be gone.
    if (there && service.plays && !there.whole) return null
    if (there && (yield* stops(there))) return null
    const record = yield* readUndo(slug, id)
    const lately = yield* playedLately(slug, id)
    const all = [
      ...Map.groupBy(record?.sent ?? [], ({ title }) =>
        holderOf(title),
      ).values(),
    ]
    // With no cursor, the read did not ask about all of them. The others come
    // to be asked about as the first ones leave the record.
    const unasked = new Set(
      there?.cursor === null ? known.slice(MOST_MISSING) : [],
    )
    // One that the Finder took out, and that the service does not show now.
    const missed = new Set(
      all
        .filter(
          (sent) =>
            service.hides &&
            there &&
            isWithheld(there, sent[0]!.title) &&
            sent.every(({ tries }) => tries.at(-1)?.value === null) &&
            (sent.some((one) => unasked.has(ownNumber(service, one.title))) ||
              sent.every(({ missedAt = now }) => missedAt === now)),
        )
        .flat()
        .map(({ place }) => place),
    )
    const isMissed = (one: Sent) =>
      missed.has(one.place) &&
      !one.missedAt &&
      !unasked.has(ownNumber(service, one.title))
    if (record?.sent.some(isMissed))
      yield* saveResult(
        slug,
        account,
        previous,
        oneWrite(commit, () =>
          Effect.gen(function* () {
            const saved = yield* readUndo(slug, id)
            if (saved)
              yield* write(slug, id, {
                ...saved,
                sent: saved.sent.map((one) =>
                  isMissed(one) ? { ...one, missedAt: now } : one,
                ),
              })
          }),
        ),
      )
    const titles = all.map((sent) =>
      missed.has(sent[0]!.place)
        ? { waits: true, step: NO_STEP }
        : stepOf(service, sent, there ?? null, now, lately),
    )
    return {
      cursor: there?.cursor,
      steps: stepsOf(
        titles.map(({ step }) => step),
        service.counts ? COUNTS_AT_ONCE : AT_ONCE,
      ),
      waits: titles.some(({ waits }) => waits),
    }
  })
  const stops = Effect.fnUntraced(function* (there: ServiceRead) {
    // An accident there is no undoing of hers: with too much gone at once,
    // the record waits for her answer, as any read does.
    const { had } = yield* hadOn(person, id)
    const { stop } = yield* weigh(
      service,
      person,
      service.episodeIds ? yield* numbered(there) : there,
      had,
      limitsOf(yield* readLimits(slug, id), previous, now),
      yield* sentThere(person, service, there, had, true),
    )
    if (stop)
      yield* saveResult(
        slug,
        account,
        previous,
        oneWrite(commit, () => writeLimits(slug, id, stop)),
      )
    return stop !== null
  })
  /** Whether nothing moved there since `cursor`; null when it does not say. */
  const isStill = Effect.fnUntraced(function* (
    cursor: string | null | undefined,
  ) {
    if (!service.cursor) return true
    const current = yield* service
      .cursor(slug, lease)
      .pipe(
        Effect.catchTag('SourceFailure', (failure) =>
          failed(slug, account, 'read', failure),
        ),
      )
    return current === null || current === ACCESS_REVOKED
      ? null
      : current.cursor === cursor
  })
  let seen = yield* look()
  // A large one takes many tries. While each leaves less to do than the one
  // before, the next goes at the next sync. Even one that was cut short did
  // some of it, which this read tells.
  const rest = seen?.steps.reduce((sum, { changes }) => sum + changes.size, 0)
  if (rest !== undefined)
    yield* saveResult(
      slug,
      account,
      previous,
      oneWrite(commit, () =>
        Effect.gen(function* () {
          const now = yield* readUndo(slug, id)
          if (!now?.tried) return
          const { times, at, rest: before = Infinity } = now.tried
          yield* write(slug, id, {
            ...now,
            tried: { times: rest < before ? 1 : times, at, rest },
          })
        }),
      ),
    )
  let lookedAgain = false
  while (seen?.steps.length) {
    const { sent, changes, out = [] } = seen.steps[0]!
    // A whole title goes only by what the account has now. The steps before
    // this one moved it too.
    if ([...changes.keys()].some(isWide)) {
      const still = yield* isStill(seen.cursor)
      if (still === null || (!still && lookedAgain)) return ended(false)
      if (!still) {
        lookedAgain = true
        seen = yield* look()
        continue
      }
    }
    lookedAgain = false
    seen.steps.shift()
    const time = yield* Clock.currentTimeMillis
    const places = new Set([...changes.values()].flat())
    const rest = yield* restOf(slug, service, sent, out)
    if (changes.size > 0) {
      const held = yield* saveResult(
        slug,
        account,
        previous,
        oneWrite(commit, () =>
          Effect.gen(function* () {
            const ledger = yield* agreements(slug)
            for (const { one, back } of sent) {
              const row = ledger.get(one.place)
              if (!row || !places.has(one.place)) continue
              const goes = sending(row, id, back, time, one.title, {})
              ledger.set(
                one.place,
                service.plays && back.value === 'watched'
                  ? knowing(goes, id, knownAs(back.at, undefined, time))
                  : goes,
              )
            }
            yield* keep(slug, ledger)
            const record = yield* readRecord(slug, id)
            if (!record) return
            const begins = new Set(
              sent.flatMap(({ one, goes }) => (goes ? [one.place] : [])),
            )
            yield* write(slug, id, {
              ...record,
              sent: record.sent.map((one) =>
                begins.has(one.place) ? { ...one, begun: true } : one,
              ),
              ...(service.tookBack && {
                step: {
                  sent: sent.map(({ one: { place }, undone, back }) => ({
                    place,
                    undone,
                    back: { value: back.value, at: back.at },
                  })),
                  changes: [...changes].map(([change, places]) => ({
                    of: ownNumber(service, change.title),
                    places,
                    rest: rest.flatMap(({ by, place, title }) =>
                      by === change ? [{ place, title }] : [],
                    ),
                  })),
                },
              }),
            })
          }),
        ),
      )
      if (!held) return ended(false)
    }
    const answer =
      changes.size > 0
        ? yield* (
            service.takeBack?.(slug, [...changes.keys()], lease) ??
            writeTo(service, slug, [...changes.keys()], lease)
          ).pipe(
            Effect.catchTag('SourceFailure', (failure) =>
              failed(slug, account, 'send', failure),
            ),
          )
        : { leftOut: [] }
    if (answer === null || answer === ACCESS_REVOKED) return ended(false)
    const { stayed: also = 0, notas } = answer
    const refused = new Set(
      answer.leftOut.flatMap((one) => changes.get(one) ?? []),
    )
    const result = yield* endStep(
      slug,
      account,
      previous,
      sent,
      refused,
      notas,
      rest.filter(({ by }) => by === null || !answer.leftOut.includes(by)),
      also,
      time,
    )
    if (!result) return ended(false)
    done += result.undone
    left += result.left
  }
  if (seen === null) return ended(false)
  const { waits } = seen
  // Waiting for an answer is no failed try, and is over in minutes.
  if (waits)
    yield* saveResult(
      slug,
      account,
      previous,
      oneWrite(commit, () =>
        Effect.gen(function* () {
          const now = yield* readUndo(slug, id)
          if (now?.tried)
            yield* write(slug, id, {
              ...now,
              tried: { ...now.tried, times: now.tried.times - 1 },
            })
        }),
      ),
    )
  return ended(!waits)
})

export type ServiceUndo =
  | {
      readonly status: 'undone'
      /** What is again as it was before the Finder wrote there. */
      readonly undone: number
      /** What stayed: she changed it since, or the service refused. */
      readonly left: number
    }
  | {
      readonly status:
        | 'off'
        | 'child'
        | 'not_connected'
        /** No send to undo, or its 30 days are over. */
        | 'nothing'
        /** Not all done yet: each sync goes on with it. */
        | 'running'
    }

/** Undoes what the Finder created or changed on the service since she
 * connected, for 30 days. */
export const undoServiceSends = Effect.fnUntraced(function* (input: {
  readonly person: string
  readonly service: ServiceId
}) {
  yield* ownSignIn
  const person = yield* resolvePerson(input.person)
  const { slug } = person
  const service = (yield* LiveServices).find(({ id }) => id === input.service)
  if (!service) return { status: 'off' } satisfies ServiceUndo
  if (childAgeOn(person.birthYear, (yield* Run).today) !== null)
    return { status: 'child' } satisfies ServiceUndo
  if (service.entries)
    return (yield* undoSends(slug, service)) satisfies ServiceUndo
  // Asked for even while a sync runs: that one ends it, or the next.
  const asked = yield* (yield* DataStore).transaction(
    { author: ENGINE_AUTHOR, message: `undo ${service.id} ${slug}` },
    () =>
      Effect.gen(function* () {
        const record = yield* readUndo(slug, service.id)
        if (!record?.sent.length) return false
        // Asked for again, it is tried at once.
        const { tried: _tried, stayed, ...asked } = record
        yield* write(slug, service.id, {
          ...asked,
          // One that is still under way goes on counting.
          ...(record.running && stayed !== undefined && { stayed }),
          running: true,
        })
        return true
      }),
  )
  if (!asked) return { status: 'nothing' } satisfies ServiceUndo
  const now = yield* Clock.currentTimeMillis
  const running: ServiceUndo = { status: 'running' }
  return yield* Effect.gen(function* () {
    const held = yield* claim(slug, service, now, true)
    if (held === null || held === 'busy') return running
    // A new connection: its first read says whether it is the same account.
    if (service.read && held.previous.syncedAt === null) return running
    const { over, undone, left } = yield* continueUndo(person, held)
    return over
      ? ({ status: 'undone', undone, left } satisfies ServiceUndo)
      : running
  }).pipe(
    Effect.scoped,
    Effect.timeoutOrElse({
      duration: LEASE_MS - 30_000,
      orElse: () =>
        Effect.as(Effect.logWarning('service undo timed out'), running),
    }),
    Effect.catchTag('SourceFailure', () => Effect.succeed(running)),
  )
})

/** What she may undo on the service, for its screen; null with nothing. */
export const undoOf = Effect.fnUntraced(function* (
  slug: string,
  service: ServiceId,
) {
  const live = (yield* LiveServices).find(({ id }) => id === service)
  if (live?.entries) return yield* undoOfSends(slug)
  const record = yield* readUndo(slug, service)
  return (
    record && {
      until: record.until,
      changes: record.sent.length,
      /** Whether it sees what she changed there since. The Finder does not
       * read MyAnimeList: the screen says so before she undoes. */
      checks: live?.read !== null,
      running: record.running ?? false,
      stayed: record.stayed ?? 0,
    }
  )
})

// The 30 days

const UNDO_FILE = new RegExp(
  `^connected-services/([^/]+)/(${SERVICE_IDS.join('|')})${SUFFIX.replace('.', '\\.')}$`,
)

/** What keeps `anilist-before.json`: the only record that is told later. */
const TOLD: Base = {
  id: 'anilist',
  numbers: ['anilist'],
  read: () => Effect.succeed(null),
}

/** Ends a record whose 30 days are over, inside a write of the store. What a cut
 * undo is known to have done goes to the agreement first, with no request. Of
 * what nobody answered stays the least that tells it at her next read
 * (`settleStep`). */
const expireRecord = Effect.fnUntraced(function* (
  slug: string,
  service: ServiceId,
  now: number,
) {
  const record = yield* readRecord(slug, service)
  if (!record || now < record.until) return false
  if (service === TOLD.id && record.step) {
    const book = yield* readBefore(slug)
    const titles = new Set(record.step.changes.map(({ of }) => of))
    const did = new Map<string, TookBack>()
    const open = new Set<string>()
    for (const of of titles) {
      const taken = book.get(of)?.taken
      if (taken?.landed) did.set(of, tookBackOf(taken))
      else if (taken) open.add(of)
    }
    const { sent, refused, notas, rest } = doneOf(TOLD, record, did)
    if (sent.length > 0)
      yield* tellUndone(slug, TOLD, sent, refused, notas, rest, now)
    if (open.size > 0) {
      const waiting = record.sent.filter(({ title }) =>
        open.has(ownNumber(TOLD, title)),
      )
      const places = new Set(waiting.map(({ place }) => place))
      yield* (yield* DataStore).write(
        pathOf(slug, service),
        JSON.stringify({
          until: record.until,
          sent: waiting.map(({ place, field, title }) => ({
            place,
            field,
            title,
            before: { value: null, at: null },
            tries: [],
          })),
          step: {
            sent: record.step.sent.filter(({ place }) => places.has(place)),
            changes: record.step.changes.filter(({ of }) => open.has(of)),
          },
        } satisfies UndoRecord) + '\n',
      )
      yield* keepUnanswered(slug)
      return false
    }
  }
  yield* dropUndo(slug, service)
  return true
})

/** Ends every record whose 30 days are over. */
export const expireUndos = Effect.gen(function* () {
  const store = yield* DataStore
  const now = yield* Clock.currentTimeMillis
  const over: string[] = []
  const ending: [slug: string, service: ServiceId][] = []
  for (const path of yield* store.list('connected-services')) {
    if (path.endsWith('/anilist-before.json')) {
      if (yield* beforeIsOver(path, now)) over.push(path)
      continue
    }
    const [, slug, service] = UNDO_FILE.exec(path) ?? []
    if (!slug) continue
    const record = yield* readAt(path)
    if (record && now >= record.until) ending.push([slug, service as ServiceId])
  }
  if (over.length + ending.length === 0) return { deleted: 0 }
  return yield* store.transactionFiles(
    { author: ENGINE_AUTHOR, message: 'expire undo of services' },
    () =>
      Effect.gen(function* () {
        let deleted = over.length
        for (const path of over) yield* store.remove(path)
        for (const [slug, service] of ending)
          if (yield* expireRecord(slug, service, now)) deleted += 1
        return { deleted }
      }),
  )
})

/** The first one waits for the start of the process to be over. */
const FIRST_SWEEP_MS = 60_000

/** A minute after the process starts and then once a day, whether or not she
 * comes: one that restarts every day still does it. */
export const undoExpiryLayer = Layer.effectDiscard(
  Effect.forkScoped(
    Effect.andThen(
      sleepWithoutHolding(FIRST_SWEEP_MS),
      Effect.forever(
        expireUndos.pipe(
          Effect.catchCause((cause) =>
            Effect.logError('undo expiry failed', cause),
          ),
          Effect.andThen(sleepWithoutHolding(DAY_MS)),
        ),
      ),
    ),
  ),
)
