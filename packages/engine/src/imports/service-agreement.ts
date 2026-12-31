import { Effect, Schema } from 'effect'
import { DataStore } from '../data/DataStore.ts'
import { parsedOnce } from '../data/read-once.ts'
import { dayThere, engineError } from '../runtime/EngineError.ts'
import type {
  LiveService,
  NumberBase,
  ServiceRead,
  ServiceTitle,
} from '../sources/connected-service.ts'
import { SERVICE_IDS, type ServiceId } from '../sources/service-ids.ts'
import { traktTimestamp } from '../sources/Source.ts'
import { changesNear, completeNear, isWithheld } from './service-near.ts'

/** How long a sync may take before another may start. */
export const LEASE_MS = 6 * 60_000

// The Finder and each account have their own observation. A successful write
// predicts the next observation, so an echo with a different date is harmless.
export const Value = Schema.Union([
  Schema.Int,
  Schema.Literals([
    'watched',
    'planned',
    'watching',
    'completed',
    'paused',
    'left',
  ]),
  Schema.Null,
])
export const Field = Schema.Struct({
  id: Schema.String,
  part: Schema.optionalKey(Schema.String),
  kind: Schema.Literals(['film', 'show', 'episode']),
  field: Schema.Literals(['rated', 'watched', 'state']),
  value: Value,
  at: Schema.NullOr(Schema.String),
})
const Origin = Schema.Literals(['finder', ...SERVICE_IDS])
// Previously only the stale value was kept. A pending write needs the
// service's own numbers too, so a partial read can identify what it covers.
const Place = {
  ids: Schema.Record(Schema.String, Schema.String),
  season: Schema.optionalKey(Schema.Int),
  number: Schema.optionalKey(Schema.Int),
}
const Pending = Schema.Union([
  Value,
  Schema.Struct({
    before: Value,
    /** The date of that value. */
    at: Schema.optionalKey(Schema.NullOr(Schema.String)),
    /** When the last write went out. */
    time: Schema.optionalKey(Schema.Finite),
    /** A read has shown what was written, though a later one may be older. */
    told: Schema.optionalKey(Schema.Literal(true)),
    ...Place,
  }),
])
/** A value that went out. */
export const Try = Schema.Struct({
  value: Value,
  /** The date that went with it. */
  at: Schema.NullOr(Schema.String),
  /** When it went out. */
  time: Schema.Finite,
})
export type Try = typeof Try.Type
/** How the Finder knows a viewing of hers, where each one counts: by its
 * number; as it went out, by its date; or, with no day, by the year the title
 * came out and when it went. `service-plays.ts` says what it is for. */
const KnownPlay = Schema.Union([
  Schema.Struct({ id: Schema.String }),
  Schema.Struct({ at: Schema.String }),
  Schema.Struct({ released: Schema.Int, time: Schema.Finite }),
])
export type KnownPlay = typeof KnownPlay.Type
const Row = Schema.Struct({
  /** The diary viewing whose score was cleared by a service. */
  diaryTarget: Schema.optionalKey(Schema.String),
  /** The Finder changed since the write-only connection was established. */
  pending: Schema.optionalKey(Schema.Boolean),
  /** A state the service gave the title by itself, for a write of the
   * Finder's. It is of that service alone, and goes to no other. */
  byItself: Schema.optionalKey(Schema.Literal(true)),
  ...Field.fields,
  origin: Origin,
  instant: Schema.Finite,
  /** The last read before a send. A delta can leave that stale image in place. */
  awaiting: Schema.optionalKey(Schema.Record(Schema.String, Pending)),
  /** Kept before each send, until the service answers or a read settles it.
   * A write may land, even late, when nobody answered or part of it was
   * refused. A retry adds to it. */
  sent: Schema.optionalKey(
    Schema.Record(
      Schema.String,
      Schema.Struct({
        tries: Schema.Array(Try),
        ...Place,
      }),
    ),
  ),
  observed: Schema.Record(Schema.String, Value),
  /** The date of what each account has, as it was read or sent. The same
   * value with a later one is a new edit there. */
  dates: Schema.optionalKey(
    Schema.Record(Schema.String, Schema.NullOr(Schema.String)),
  ),
  /** The day each account has for a watch, when a write of the Finder's gave
   * it: it may leave with the watch. */
  wrote: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
  /** The accounts that did not take a watch out, for only having a count. */
  counted: Schema.optionalKey(
    Schema.Record(Schema.String, Schema.Literal(true)),
  ),
  /** The number of the play that a watch with no day became as the Finder sent
   * it: she may leave that account and come back. */
  given: Schema.optionalKey(Schema.String),
  /** The viewing each account has for this watch. */
  plays: Schema.optionalKey(Schema.Record(Schema.String, KnownPlay)),
  /** The other plays each account had of it while the watch was here, or may
   * still get from us: found there once she took it out, they are no new
   * watch. */
  others: Schema.optionalKey(
    Schema.Record(Schema.String, Schema.Array(KnownPlay)),
  ),
  /** The value she undid on each account: it is not sent there again. */
  held: Schema.optionalKey(Schema.Record(Schema.String, Value)),
})
export type Observation = typeof Field.Type
export type Agreement = typeof Row.Type
export type Ledger = Map<string, Agreement>
export type Snapshot = Map<string, Observation>
export const key = (item: Observation) =>
  item.field + ' ' + item.id + (item.part ? ' ' + item.part : '')
const path = (slug: string) => 'connected-services/' + slug + '/agreement.json'
const parse = Schema.decodeUnknownEffect(
  Schema.fromJsonString(Schema.Array(Schema.Unknown)),
)
const decode = Schema.decodeUnknownEffect(Schema.Array(Row))
/** How many rows are read before the rest of the server gets its turn: a large
 * account has over 20,000 (#4196). */
export const ROWS_PER_TURN = 2000
export const agreements = Effect.fnUntraced(function* (slug: string) {
  const body = yield* (yield* DataStore).read(path(slug))
  const ledger: Ledger = new Map()
  if (body === null) return ledger
  const invalid = () =>
    engineError('invalid_data', 'registro de sincronização inválido')
  const rows = yield* parsedOnce(
    path(slug),
    body,
    Effect.gen(function* () {
      const raw = yield* Effect.mapError(parse(body), invalid)
      const decoded: Agreement[] = []
      for (let at = 0; at < raw.length; at += ROWS_PER_TURN) {
        yield* Effect.yieldNow
        const part = raw.slice(at, at + ROWS_PER_TURN)
        for (const row of yield* Effect.mapError(decode(part), invalid))
          decoded.push(row)
      }
      return decoded
    }),
  )
  // The steps of a sync set rows of their own in it.
  for (const row of rows) ledger.set(key(row), row)
  return ledger
})
export const keep = Effect.fnUntraced(function* (slug: string, ledger: Ledger) {
  const store = yield* DataStore
  yield* Effect.yieldNow
  if (ledger.size)
    yield* store.write(path(slug), JSON.stringify([...ledger.values()]) + '\n')
  else yield* store.remove(path(slug))
})

const prior = (pending: typeof Pending.Type) =>
  pending !== null && typeof pending === 'object' ? pending.before : pending

const dateBefore = (pending: typeof Pending.Type) =>
  pending !== null && typeof pending === 'object' ? pending.at : undefined

/** Whether no read has shown yet what the last write put there. */
const isUntold = (pending: typeof Pending.Type) =>
  pending === null || typeof pending !== 'object' || pending.told !== true

/** Whether the service has yet to show anything at a place that was empty
 * there before the Finder wrote. What it lacks of that, it never kept. */
export const isUnproven = (row: Agreement, service: ServiceId) => {
  const waits = row.awaiting?.[service]
  return waits !== undefined && isUntold(waits) && prior(waits) === null
}

/** The service still reports the exact value from before our write. */
const stillBefore = (
  waits: typeof Pending.Type,
  value: Observation['value'],
  at: Observation['at'],
) =>
  isUntold(waits) && prior(waits) === value && !redated(dateBefore(waits), at)

/** The row once a read has what the service had before the write of ours that
 * it took: it did not keep it, and she took nothing out (#5177). The same value
 * does not go there again. Null when that is not so. */
function notKept(
  row: Agreement,
  service: ServiceId,
  { value, at }: Pick<Observation, 'value' | 'at'>,
): Agreement | null {
  const waits = row.awaiting?.[service]
  const wrote = row.observed[service]
  if (
    waits === undefined ||
    wrote == null ||
    wrote === value ||
    row.byItself ||
    !stillBefore(waits, value, at)
  )
    return null
  const { [service]: _waits, ...awaiting } = row.awaiting ?? {}
  return {
    ...row,
    awaiting,
    ...observing(row, service, { value, at }),
    ...(row.value === wrote && { held: { ...row.held, [service]: wrote } }),
  }
}

/** Whether the state of a film is only what the service made of a watch the
 * Finder sent, before any read showed it as finished. */
const isMadeOfWatch = (
  row: Agreement,
  service: ServiceId,
  { value }: Pick<Observation, 'value'>,
) => {
  const waits = row.awaiting?.[service]
  return (
    row.kind === 'film' &&
    row.field === 'state' &&
    row.observed[service] === 'completed' &&
    value !== null &&
    value !== 'completed' &&
    waits !== undefined &&
    isUntold(waits)
  )
}

/** When our last write went there, whether or not it was answered. */
const lastSent = (row: Agreement, service: ServiceId) => {
  const waits = row.awaiting?.[service]
  return Math.max(
    (typeof waits === 'object' && waits?.time) || 0,
    ...(row.sent?.[service]?.tries ?? []).map(({ time }) => time),
  )
}

/** Whether a read may still tell of the time before the last write of ours. */
export const mayBeStale = (
  row: Agreement,
  service: ServiceId,
  staleMs: number | undefined,
  now: number,
) => staleMs !== undefined && now < lastSent(row, service) + staleMs

const placeOf = (title: ServiceTitle, ids: ServiceTitle['ids']) => ({
  ids: { ...ids, ...title.ids },
  ...(title.season !== undefined && { season: title.season }),
  ...(title.number !== undefined && { number: title.number }),
})

export const sending = (
  row: Agreement,
  service: ServiceId,
  { value, at }: Pick<Observation, 'value' | 'at'>,
  time: number,
  title: ServiceTitle,
  ids: ServiceTitle['ids'],
): Agreement => ({
  ...row,
  sent: {
    ...row.sent,
    [service]: {
      tries: [
        ...(row.sent?.[service]?.tries ?? []).filter(
          (one) => one.value !== value || one.at !== at,
        ),
        { value, at, time },
      ],
      ...placeOf(title, ids),
    },
  },
})

/** How far a service's clock may be from ours. */
export const CLOCKS_APART_MS = 60_000

/** A day or an instant, in seconds. */
export const second = (at: string) =>
  Math.floor(Date.parse(at.includes('T') ? at : traktTimestamp(at)) / 1000)

/** Whether both are one moment. An account may keep only the day of it. */
const isAt = (known: string, at: string) =>
  at.length === 10
    ? (known.length === 10 ? known : dayThere(known)) === at
    : second(known) === second(at)

/** Whether an account dates a value otherwise than it did. */
export const redated = (known: string | null | undefined, at: string | null) =>
  known !== undefined && at !== null && (known === null || !isAt(known, at))

/** What an account has now, by a read or by a send it took. */
export const observing = (
  { observed, dates }: Pick<Agreement, 'observed' | 'dates'>,
  service: ServiceId,
  { value, at }: Pick<Observation, 'value' | 'at'>,
) => ({
  observed: { ...observed, [service]: value },
  dates: { ...dates, [service]: at },
})

/** Whether she watched again, on the account, an episode that the Finder
 * no longer has: its list there may still show the watch that went out. */
export const watchedAgain = (
  row: Agreement | undefined,
  service: ServiceId,
  before: string | null,
  at: string | null,
) =>
  row?.value === null &&
  at !== null &&
  redated(before, at) &&
  (row.observed[service] === null ||
    Date.parse(at) > row.instant ||
    // What an undo put back there has the date it had.
    (before !== null && row.held !== undefined && service in row.held))

type Told = Pick<Observation, 'value' | 'at'>

/** Whether the Finder does not send this value to the account: she undid it
 * there, and has not changed it since. */
export const isHeld = ({ held, value }: Agreement, service: ServiceId) =>
  held !== undefined && service in held && held[service] === value

/** Whether what a read says is what the Finder put back there as she undid
 * what it had sent. It is no edit of hers. */
export const isPutBack = (
  row: Agreement | undefined,
  service: ServiceId,
  { value, at }: Told,
) =>
  row?.held !== undefined &&
  service in row.held &&
  row.observed[service] === value &&
  !redated(row.dates?.[service], at)

/** Whether what the service says now is a write of ours that nobody
 * answered. Her own edit there may have the same value, and its date tells:
 * a watch has the day of the viewing, a Nota the moment she gave it. */
export const isOurs = (
  row: Agreement | undefined,
  service: ServiceId,
  told: Told,
  entryDates?: boolean,
) =>
  row !== undefined &&
  wrote(row.sent?.[service]?.tries ?? [], row.field, told, entryDates)

/** Whether one of the `tries` is what the account says. */
export const wrote = (
  tries: readonly Try[],
  field: Observation['field'],
  { value, at }: Told,
  /** Whether the service dates a Nota as its entry (`LiveService`). */
  entryDates = false,
) =>
  tries.some((one) => {
    if (one.value !== value) return false
    if (value === null || at === null) return true
    if (one.at !== null && isAt(one.at, at)) return true
    if (one.at !== null && field === 'watched') return false
    // Some services date what arrives without a date, or a state, themselves.
    const late =
      one.at === null || field === 'state' || (field === 'rated' && entryDates)
        ? LEASE_MS
        : 0
    return Date.parse(at) <= one.time + late
  })

export function settled(row: Agreement, service: ServiceId): Agreement {
  if (!row.sent?.[service]) return row
  const { [service]: _done, ...sent } = row.sent
  return { ...row, sent }
}

export function awaitingRead(
  row: Agreement,
  service: ServiceId,
  title: ServiceTitle,
  ids: ServiceTitle['ids'],
  time: number,
) {
  const previous = row.awaiting?.[service]
  const before =
    previous === undefined ? (row.observed[service] ?? null) : prior(previous)
  const at =
    previous === undefined ? row.dates?.[service] : dateBefore(previous)
  return {
    ...row.awaiting,
    [service]: {
      before,
      ...(at !== undefined && { at }),
      time,
      ...(previous !== undefined &&
        !isUntold(previous) && { told: true as const }),
      ...placeOf(title, ids),
    },
  }
}

/** What these sites number apart: the same number is one film and one show. */
const APART: ReadonlySet<NumberBase> = new Set<NumberBase>(['tmdb', 'tvdb'])

/** Whether a number is of the same title in both. By the other ones it is,
 * even an anime film that a service files as a show. */
export const isNumbered = (
  base: NumberBase,
  a: Pick<ServiceTitle, 'kind' | 'ids'>,
  b: Pick<ServiceTitle, 'kind' | 'ids'>,
) =>
  a.ids[base] !== undefined &&
  a.ids[base] === b.ids[base] &&
  (!APART.has(base) || (a.kind === 'film') === (b.kind === 'film'))

const removal = { rated: 'unrated', state: 'unlisted', watched: 'unwatched' }

/** Whether the read has what went out by the numbers it went with: the last it
 * says of them. The answer may call the title something the Finder cannot
 * place, and that is no removal. */
export function stillThere({ id, numbers }: LiveService, read: ServiceRead) {
  return (row: Agreement) => {
    const pending = row.awaiting?.[id] ?? row.sent?.[id]
    if (!pending || typeof pending !== 'object') return false
    // Nobody said that it left.
    if (isWithheld(read, pending)) return true
    const last = changesNear(read, pending).findLast(
      ({ change, title }) =>
        (change === row.field || change === removal[row.field]) &&
        title.number === pending.number &&
        (title.season ?? 1) === (pending.season ?? 1) &&
        numbers.some((n) =>
          isNumbered(n, { kind: row.kind, ids: pending.ids }, title),
        ),
    )
    return last?.change === row.field
  }
}

// A complete title covers all its episodes. A list of IDs only proves
// absence when we know its native ID, or the list itself is empty.
export function coverage({ id, numbers }: LiveService, read: ServiceRead) {
  const listed = read.listed && new Set(read.listed)
  const base = numbers[0]
  return (row: Agreement) => {
    const pending = row.awaiting?.[id] ?? row.sent?.[id]
    if (!pending || typeof pending !== 'object') return read.whole
    if (isWithheld(read, pending)) return false
    const matches = (title: ServiceTitle) => {
      const shared = numbers.find(
        (n) => pending.ids[n] !== undefined && title.ids[n] !== undefined,
      )
      return (
        shared !== undefined &&
        isNumbered(shared, { kind: row.kind, ids: pending.ids }, title)
      )
    }
    if (completeNear(read, pending).some(matches)) return true
    const changes = changesNear(read, pending).filter((change) =>
      matches(change.title),
    )
    if (!changes.length) {
      const native = base && pending.ids[base]
      return (
        read.whole ||
        listed?.size === 0 ||
        (listed !== undefined && native !== undefined && !listed.has(native))
      )
    }
    if (read.whole && !read.complete) return true
    return changes.some(
      ({ title, change }) =>
        (change === row.field || change === removal[row.field]) &&
        title.number === pending.number &&
        title.season === pending.season,
    )
  }
}

/** Whether an account that is to lose a value has it from after its removal.
 * Any other new date says nothing: she may have deleted a later play or put a
 * day right, and a service dates by itself what had no date or what we wrote. */
const datedAfter = (
  row: Agreement,
  service: ServiceId,
  { kind, field, value, at }: Observation,
  /** Its lists may be from before our last write. */
  lags: boolean,
) =>
  row.value === null &&
  value !== null &&
  field !== 'state' &&
  at !== null &&
  at.length > 10 &&
  Date.parse(at) > row.instant &&
  row.observed[service] === value &&
  // Episodes marked in one go get theirs once another one is watched.
  (kind === 'film' || row.dates?.[service] != null) &&
  (lags || row.awaiting?.[service] === undefined) &&
  redated(row.dates?.[service], at) &&
  !isOurs(row, service, { value, at })

/** The day an account has for a watch, once it is one that a write of the
 * Finder's gave it: the one that went, or the moment it got there. */
const dayWritten = (
  row: Agreement,
  service: ServiceId,
  { field, value, at }: Observation,
) => {
  if (field !== 'watched' || value !== 'watched' || at === null) return null
  const waits = row.awaiting?.[service]
  const known = row.dates?.[service]
  const tries = [
    ...(row.sent?.[service]?.tries ?? []),
    ...(typeof waits === 'object' &&
    waits?.time !== undefined &&
    known !== undefined
      ? [{ value: 'watched' as const, at: known, time: waits.time }]
      : []),
  ]
  return tries.some(
    (one) =>
      wrote([one], field, { value, at }) &&
      (one.at !== null || Date.parse(at) >= one.time - CLOCKS_APART_MS),
  )
    ? at
    : null
}

/** The row once she put a value on an account while its removal was on the way
 * there, at `now`. */
export function putAgain(
  row: Agreement,
  service: ServiceId,
  { value, at }: Told,
  now: number,
): Agreement {
  const { byItself: _byItself, held: _held, counted: _counted, ...rest } = row
  const { [service]: _read, ...awaiting } = row.awaiting ?? {}
  return {
    ...rest,
    value,
    at,
    origin: service,
    instant: now,
    ...observing(row, service, { value, at }),
    awaiting,
    pending: true,
  }
}

/** Whether the service that said it is gone, and only what she undid on another
 * one still counts: the Finder has not been asked whether it has it too. */
const isKeptHeld = ({ origin, observed, held }: Agreement) =>
  origin === 'finder' && observed.finder === undefined && held !== undefined

/** Takes a read, or what the Finder has, into the agreement. Gives how many
 * writes of ours the service took and did not keep. */
export function compare(
  ledger: Ledger,
  origin: ServiceId | 'finder',
  snapshot: Snapshot,
  now: number,
  {
    covered,
    still,
    duringRead,
    staleMs,
    places,
    kept,
    entryDates,
    known,
    listed,
    sent,
  }: {
    covered?: ((row: Agreement) => boolean) | undefined
    still?: ((row: Agreement) => boolean) | undefined
    duringRead?: boolean
    staleMs?: number | undefined
    /** The states the service has a place for; absent, all of them. */
    places?: LiveService['states'] | undefined
    /** What a Nota reads back as there (`ServiceRead.kept`). */
    kept?: ServiceRead['kept'] | undefined
    entryDates?: LiveService['entryDates'] | undefined
    /** Whether the watch it has is only the one that she took out here. */
    known?: ((row: Agreement) => boolean) | undefined
    /** Whether the title was already agreed on with the service. */
    listed?: ((row: Agreement) => boolean) | undefined
    /** Whether the watch it has is only the one the Finder sent. */
    sent?: ((row: Agreement) => boolean) | undefined
  } = {},
) {
  let unkept = 0
  if (origin === 'finder')
    for (const [place, row] of ledger)
      if (isKeptHeld(row) && snapshot.get(place)?.value !== row.value)
        ledger.delete(place)
  for (const [place, row] of ledger)
    if (
      (row.observed[origin] != null ||
        row.awaiting?.[origin] !== undefined ||
        row.sent?.[origin] !== undefined) &&
      !snapshot.has(place) &&
      !still?.(row)
    )
      snapshot.set(place, {
        id: row.id,
        ...(row.part && { part: row.part }),
        field: row.field,
        kind: row.kind,
        value: null,
        at: null,
      })
  for (const [place, change] of snapshot) {
    const row = ledger.get(place)
    const day = row && origin !== 'finder' && dayWritten(row, origin, change)
    const saved = day
      ? { ...row!, wrote: { ...row!.wrote, [origin]: day } }
      : row
    const attempt = origin === 'finder' ? undefined : saved?.sent?.[origin]
    // Whatever a read says of the title settles the attempt.
    const old = saved && origin !== 'finder' ? settled(saved, origin) : saved
    const waits = old?.awaiting?.[origin]
    // The same value may come with a new date. The next send keeps it, to
    // know the image it leaves behind.
    const dated =
      old && origin !== 'finder' && change.at !== null
        ? { dates: { ...old.dates, [origin]: change.at } }
        : {}
    // After a write of ours to one that may answer as before it, only a whole
    // read once that time is over settles what is there: a list that did not
    // come still has what the last one that did said.
    const stale =
      saved !== undefined &&
      origin !== 'finder' &&
      staleMs !== undefined &&
      lastSent(saved, origin) > 0 &&
      (mayBeStale(saved, origin, staleMs, now) || covered?.(saved) !== true)
    const settles =
      saved !== undefined &&
      staleMs !== undefined &&
      !stale &&
      covered?.(saved) === true
    // With another date it is no stale image of what we replaced.
    const pending =
      settles ||
      (waits !== undefined &&
        prior(waits) === change.value &&
        redated(dateBefore(waits), change.at))
        ? undefined
        : waits
    if (
      old &&
      pending !== undefined &&
      prior(pending) === change.value &&
      old.observed[origin] !== change.value &&
      !covered?.(saved ?? old)
    )
      continue
    // Not dated after our write, it may be from before it: an account that
    // answers from a cache has not deleted what has just gone there.
    if (
      old &&
      stale &&
      old.observed[origin] !== change.value &&
      // What the last write was to put there is there, by it or by her.
      !(
        attempt?.tries.at(-1)?.value === change.value &&
        saved.value === change.value
      ) &&
      !(attempt && isOurs(saved, origin, change)) &&
      !(change.at !== null && Date.parse(change.at) > lastSent(saved, origin))
    )
      continue
    if (old && origin !== 'finder') {
      const without = notKept(old, origin, change)
      if (without) {
        unkept++
        ledger.set(place, without)
        continue
      }
      if (isMadeOfWatch(old, origin, change)) {
        const { [origin]: _made, ...awaiting } = old.awaiting ?? {}
        ledger.set(place, {
          ...old,
          awaiting,
          ...observing(old, origin, change),
        })
        continue
      }
    }
    // The date of a Nota there may be of anything else in its entry.
    const dates = change.field !== 'rated' || !entryDates
    // It had not left there yet as she took it out, and is no new one.
    const before =
      old?.value === null && change.value === 'watched' && known?.(old) === true
    if (old && before && old.observed[origin] !== 'watched') {
      const { [origin]: _over, ...awaiting } = old.awaiting ?? {}
      ledger.set(place, {
        ...old,
        awaiting,
        ...observing(old, origin as ServiceId, change),
      })
      continue
    }
    const awaiting = { ...old?.awaiting }
    // Until then the next list may be older than this one.
    if (!stale || old?.observed[origin] !== change.value)
      delete awaiting[origin]
    else if (waits !== null && typeof waits === 'object')
      awaiting[origin] = { ...waits, told: true }
    // Her scale there has fewer steps, and this one is the Nota the Finder has.
    // Or only the scale changed, and nothing goes there for that.
    if (
      old &&
      origin !== 'finder' &&
      change.field === 'rated' &&
      typeof change.value === 'number' &&
      typeof old.value === 'number' &&
      change.value !== old.value
    ) {
      const rescaled =
        typeof old.observed[origin] === 'number' &&
        old.observed[origin] !== change.value &&
        kept !== undefined &&
        old.dates?.[origin] != null &&
        !redated(old.dates[origin], change.at)
      if (rescaled || kept?.(old.value) === change.value) {
        ledger.set(place, {
          ...old,
          awaiting,
          ...observing(old, origin, change),
          ...(rescaled &&
            kept?.(old.value) !== change.value && {
              held: { ...old.held, [origin]: old.value },
            }),
        })
        continue
      }
    }
    // The Finder took it out, she put it back there, and has now watched or
    // rated it again: the date says so.
    const anew =
      dates &&
      !before &&
      origin !== 'finder' &&
      old?.held !== undefined &&
      origin in old.held &&
      change.field !== 'state' &&
      old.observed[origin] === change.value &&
      old.dates?.[origin] != null &&
      redated(old.dates[origin], change.at)
    const given =
      dates &&
      !before &&
      origin !== 'finder' &&
      saved !== undefined &&
      datedAfter(saved, origin, change, staleMs !== undefined)
    let again = anew || given
    if (saved && old && attempt) {
      const last = Math.max(...attempt.tries.map(({ time }) => time))
      const same = change.value === (old.observed[origin] ?? null)
      // She may rate or watch it again as it was before the write. The
      // date we sent with that value ourselves may be later than now.
      again =
        given ||
        (same &&
          dates &&
          change.field !== 'state' &&
          change.at !== null &&
          redated(old.dates?.[origin], change.at) &&
          !(origin !== 'finder' && isOurs(saved, origin, change)) &&
          change.at.length > 10 &&
          Date.parse(change.at) > Math.max(last, old.instant))
      if (same && !again) {
        // Without news of the title the attempt stays, and is sent again. A
        // read after its last chance to land would have told of it.
        const over =
          !stale && (covered?.(saved) === true || now >= last + LEASE_MS)
        const observed = { ...old.observed, [origin]: change.value }
        ledger.set(
          place,
          over
            ? { ...old, ...dated, awaiting, observed }
            : { ...saved, ...dated, awaiting },
        )
        continue
      }
      // Our own write, whose answer was lost. It is no edit of hers, so the
      // Finder's newer value stays and goes out again.
      if (
        !same &&
        origin !== 'finder' &&
        isOurs(saved, origin, change, entryDates)
      ) {
        const { tries: _tries, ...of } = attempt
        ledger.set(place, {
          ...old,
          awaiting: {
            ...awaiting,
            ...(stale && {
              [origin]: {
                before: old.observed[origin] ?? null,
                time: last,
                ...of,
              },
            }),
          },
          ...observing(old, origin, change),
        })
        continue
      }
    }
    if (old?.observed[origin] === change.value && !again) {
      ledger.set(place, { ...old, ...dated, awaiting })
      continue
    }
    const had = { observed: old?.observed ?? {}, dates: old?.dates ?? {} }
    const seen =
      origin === 'finder'
        ? { ...had, observed: { ...had.observed, finder: change.value } }
        : observing(had, origin, change)
    const recorded = Date.parse(change.at ?? '')
    // One of a list she had the title in, or of the one under what the Finder
    // took out: its date is of when she put it there, not of this change.
    const changedList =
      (origin === 'simkl' || origin === 'trakt') &&
      change.field === 'state' &&
      (old?.observed[origin] != null ||
        (old?.value === null &&
          pending !== undefined &&
          prior(pending) !== null &&
          prior(pending) !== change.value) ||
        (settles && old?.value === null && old.observed[origin] === null))
    // An account that had no watch, or confirmed the removal, and now reports one
    // recorded a new edit, even when the viewing itself was years ago.
    const restored =
      change.field === 'watched' &&
      change.value === 'watched' &&
      (anew ||
        given ||
        old?.observed[origin] === null ||
        (attempt !== undefined && old?.observed[origin] === undefined)) &&
      pending === undefined
    // A viewing day doesn't date the edit. A day-only rating is at least
    // as new as the agreement it changed. For edits seen under the write
    // lock we also know they happened during this read.
    let instant = Number.isFinite(recorded) ? recorded : 0
    // What she does here comes after what was agreed, though the clock stepped
    // back meanwhile.
    const present = origin === 'finder' ? Math.max(now, old?.instant ?? 0) : now
    if (restored) instant = Math.max(instant, present)
    else if (change.value === null || changedList)
      // An account is newer than what it said itself, though its clock be ahead.
      instant =
        old?.origin === origin ? Math.max(present, old.instant) : present
    else if (origin === 'finder' && (old || duringRead)) {
      if (!Number.isFinite(recorded) || change.field === 'watched')
        instant = present
      else if (change.at?.length === 10) {
        // An invalidated account observation cannot date a Finder edit.
        // Its replacement competes on its own timestamp below.
        const baseline =
          old && old.observed[old.origin] !== undefined ? old.instant : 0
        instant = duringRead ? now : Math.max(instant, baseline)
      }
    }
    // Out of a list there, she did not leave the state she has here by now
    // when that one has no list: Pausado on Trakt.
    const elsewhere =
      old != null &&
      change.field === 'state' &&
      change.value === null &&
      old.value !== null &&
      old.kind !== 'episode' &&
      places?.[old.kind].some((one) => one === old.value) === false
    // Such a date says nothing of when she gave the Nota. On an account that
    // had none agreed, as one that has just been connected, hers here stays.
    const undated =
      !dates &&
      old != null &&
      old.value !== null &&
      change.value !== null &&
      old.observed[origin] === undefined &&
      // With none there until now, she has just given it.
      !listed?.(old)
    // The date the Finder's own play has there makes it no later watch.
    const sameWatch =
      old != null &&
      change.field === 'watched' &&
      change.value === 'watched' &&
      old.value === 'watched' &&
      sent?.(old) === true
    const wins =
      !old ||
      (!elsewhere &&
        !undated &&
        !sameWatch &&
        (instant > old.instant ||
          (instant === old.instant &&
            (origin === 'finder' || old.origin === origin))))
    ledger.set(
      place,
      wins
        ? {
            ...change,
            ...(origin !== 'finder' &&
              old?.diaryTarget && {
                diaryTarget: old.diaryTarget,
              }),
            origin,
            instant,
            ...seen,
            awaiting,
            ...(old?.sent && { sent: old.sent }),
            ...(old?.wrote && { wrote: old.wrote }),
            ...(old?.plays && { plays: old.plays }),
            ...(old?.others && { others: old.others }),
            // What she undid is held only until its value changes.
            ...(old?.held && old.value === change.value && { held: old.held }),
            // Simkl may choose another one than we took it for.
            ...(old?.byItself &&
              old.origin === origin &&
              (change.value === 'watching' || change.value === 'completed') && {
                byItself: old.byItself,
              }),
            pending: old?.value !== change.value || !!old?.pending,
          }
        : { ...old, ...seen, awaiting },
    )
  }
  return unkept
}

/** What she undid on an account says nothing of the next one. */
export const dropHeld = Effect.fnUntraced(function* (
  slug: string,
  service: ServiceId,
) {
  const ledger = yield* agreements(slug)
  for (const [place, row] of ledger) {
    if (row.held === undefined || !(service in row.held)) continue
    const { [service]: _undone, ...held } = row.held
    ledger.set(place, { ...row, held })
  }
  yield* keep(slug, ledger)
})

// A disconnect is not a deletion to pass on. Only another account that
// already has this value can own it now. A local line that remains will be
// observed afresh on the next run, but one that she undid on another account
// is kept until then (`isKeptHeld`): it is not to go there again.
export const forgetAgreement = Effect.fnUntraced(function* (
  slug: string,
  id: ServiceId,
) {
  const ledger = yield* agreements(slug)
  if (!ledger.size) return
  for (const [place, row] of ledger) {
    const { [id]: _gone, ...observed } = row.observed
    const awaiting = { ...row.awaiting }
    delete awaiting[id]
    const { sent } = settled(row, id)
    const { [id]: _date, ...dates } = row.dates ?? {}
    const { [id]: _play, ...plays } = row.plays ?? {}
    const { [id]: _others, ...others } = row.others ?? {}
    const { [id]: _undone, ...held } = row.held ?? {}
    const { [id]: _day, ...wrote } = row.wrote ?? {}
    const origin =
      row.origin === id
        ? SERVICE_IDS.find(
            (other) => other !== 'myanimelist' && observed[other] === row.value,
          )
        : row.origin
    const isKept =
      !origin && Object.values(held).some((value) => value === row.value)
    const { finder: _finder, ...accounts } = observed
    if (!origin && !isKept) ledger.delete(place)
    else
      ledger.set(place, {
        ...row,
        origin: origin ?? 'finder',
        awaiting,
        ...(sent && { sent }),
        observed: isKept ? accounts : observed,
        dates,
        ...(row.plays && { plays }),
        ...(row.others && { others }),
        ...(row.held && { held }),
        ...(row.wrote && { wrote }),
        ...(id === 'myanimelist' && { pending: false }),
      })
  }
  yield* keep(slug, ledger)
})
