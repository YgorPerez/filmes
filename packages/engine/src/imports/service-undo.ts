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
  type LiveService,
  type ServiceChange,
  type ServiceRead,
  type ServiceTitle,
} from '../sources/connected-service.ts'
import { beforeIsOver, beforePath } from '../sources/anilist-before.ts'
import { type ServiceId, SERVICE_IDS } from '../sources/service-ids.ts'
import {
  agreements,
  awaitingRead,
  Field,
  isEntryDated,
  keep,
  LEASE_MS,
  observing,
  sending,
  settled,
  Try,
  Value,
  wrote,
  type Ledger,
  type Observation,
} from './service-agreement.ts'
import {
  claim,
  failed,
  oneWrite,
  saveResult,
  type Account,
} from './service-lease.ts'
import {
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
import { changesNear } from './service-near.ts'
import {
  isThat,
  knowing,
  knownAs,
  playedLately,
  playsOnTheWay,
  writeTo,
  type Watched,
} from './service-plays.ts'
import { without } from './service-list.ts'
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
export const UNDO_MS = 30 * DAY_MS
/** How far a service's clock may be from ours. */
const CLOCKS_APART_MS = 60_000
/** Changes in one write of an undo: what an interruption repeats. */
const AT_ONCE = 200
/** After this many tries that did not end it, the next ones wait: until then
 * nothing else is read or sent there. */
const TRIES = 3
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
  before: Schema.Struct({ value: Value, at: Schema.NullOr(Schema.String) }),
  /** The Finder's own values since. */
  tries: Schema.Array(Try),
  /** The service has not answered the last one. */
  open: Schema.optionalKey(Schema.Literal(true)),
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
  /** The tries since she asked, and when the last one started. */
  tried: Schema.optionalKey(
    Schema.Struct({ times: Schema.Int, at: Schema.Finite }),
  ),
  /** How many sends the last undo left there. It stays once that one is over,
   * for her to read: most end after the page has answered. */
  stayed: Schema.optionalKey(Schema.Int),
  sent: Schema.Array(Sent),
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

/** The record of her sends, while its 30 days last. */
export const readUndo = Effect.fnUntraced(function* (
  slug: string,
  service: ServiceId,
) {
  const record = yield* readAt(pathOf(slug, service))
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
  readonly before: Pick<Observation, 'value' | 'at'>
  /** The year it came out, of a viewing with no day. */
  readonly released?: number | undefined
  readonly created: boolean
  readonly unknown: boolean
}

/** Writes down what goes out at `time`, inside the write that comes before
 * the send. `since`: when she connected. */
export const noteSends = Effect.fnUntraced(function* (
  slug: string,
  service: Pick<LiveService, 'id' | 'read'>,
  since: number,
  sends: readonly Sending[],
  time: number,
) {
  const { id } = service
  const until = since + UNDO_MS
  if (time >= until) return yield* dropUndo(slug, id)
  const record = (yield* readUndo(slug, id)) ?? { until, sent: [] }
  const sent = new Map(record.sent.map((one) => [one.place, one]))
  const created = new Set(
    record.sent.flatMap((one) => (one.created ? [holderOf(one.title)] : [])),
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
        [known.before, ...known.tries].some(
          (one) => one.value === before.value,
        ))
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
            before: { value: before.value, at: before.at },
            ...((is.created || created.has(holderOf(named))) && {
              created: true as const,
            }),
            ...(is.unknown && { unknown: true as const }),
          }),
      title: named,
      ...(released !== undefined && { released }),
      tries: [
        ...(same ? known.tries : []).filter(
          (one) => one.value !== value || one.at !== at,
        ),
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
      const tries = one.tries.slice(0, -1)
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

/** What to do with each send: put back what was there, count it as undone,
 * leave what is there now, or ask again in a moment. */
function verdictOf(
  one: Sent,
  read: ServiceRead | null,
  now: number,
  { id, plays, staleMs = 0 }: Pick<LiveService, 'id' | 'plays' | 'staleMs'>,
  /** The titles whose play went there and may not be in this read yet. */
  lately: ReadonlySet<string>,
  /** When the last send of the title went. */
  lastSent: number,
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
  if (has.every(({ value }) => value === before.value))
    return late || stale ? 'wait' : 'done'
  // It has been put back already, and a second one would count twice.
  if (
    plays &&
    field === 'watched' &&
    there.length === 0 &&
    lately.has(title.ids['imdb'] ?? '')
  )
    return 'wait'
  // The date is of the entry, which a later send of ours moved too. One that the
  // Finder's own watch started or ended is still as the Finder left it.
  const ours = (told: Told) =>
    isEntryDated(id, field)
      ? wrote(tries, field, { ...told, at: null }) ||
        ((told.value === 'completed' || told.value === 'watching') &&
          (tries.at(-1)?.value === 'watching' ||
            tries.at(-1)?.value === null) &&
          told.at !== null &&
          Date.parse(told.at) <= lastSent + CLOCKS_APART_MS)
      : wrote(tries, field, told)
  return !one.unknown && has.every(ours) ? 'revert' : 'leave'
}

type Verdict = ReturnType<typeof verdictOf>
type Judged = readonly (readonly [one: Sent, is: Verdict])[]
type Told = Pick<Observation, 'value' | 'at'>

/** A send whose undoing ends with this step, and what is there after it. */
interface Undoing {
  readonly one: Sent
  readonly undone: boolean
  readonly back: Told
}

interface Step {
  readonly sent: readonly Undoing[]
  /** What goes, and the sends that each one undoes. */
  readonly changes: ReadonlyMap<ServiceChange, readonly string[]>
}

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
  /** The service knows itself what it had (`LiveService.takeBack`). */
  knows: boolean,
): { changes: Step['changes']; back: ReadonlyMap<string, Told> } {
  const sent = judged.map(([one]) => one)
  const reverts = judged.flatMap(([one, is]) => (is === 'revert' ? [one] : []))
  const changes = new Map<ServiceChange, readonly string[]>()
  const back = new Map<string, Told>()
  const undo = (one: Sent, change = backOf(one), told: Told = one.before) => {
    changes.set(change, [...(changes.get(change) ?? []), one.place])
    back.set(one.place, told)
  }
  const done = { changes, back }
  const [first] = sent
  if (first === undefined || reverts.length === 0) return done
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
    sent.every(({ before }) => before.value === null)
  ) {
    // The episodes too: Simkl gives them back to a title that returns.
    for (const one of reverts) if (one.title.kind === 'episode') undo(one)
    const out = takenOut(first.title)
    changes.set(out, [])
    for (const one of reverts) if (!back.has(one.place)) undo(one, out)
    return done
  }
  // An entry the Finder took out goes back whole.
  const isGone =
    read !== null &&
    !changesNear(read, first.title).some(({ title }) =>
      shares(title, first.title),
    )
  if (knows && (film || isGone)) {
    for (const one of reverts) undo(one)
    return done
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
      else if (knows && was === 'completed') undo(one)
      else if (was === 'planned' && !hasWatch) undo(one)
      else if (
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
    const change = backOf(state)
    undo(state, change)
    for (const one of reverts)
      if (one.field === 'watched' && one.before.value === null)
        undo(one, change)
  }
  return done
}

/** The sends of one title, whole. */
function stepOf(
  service: LiveService,
  sent: readonly Sent[],
  read: ServiceRead | null,
  now: number,
  lately: ReadonlySet<string>,
): { step: Step; waits: boolean } {
  const lastSent = Math.max(
    ...sent.flatMap(({ tries }) => tries.map(({ time }) => time)),
  )
  const judged = sent.map(
    (one) =>
      [one, verdictOf(one, read, now, service, lately, lastSent)] as const,
  )
  // One of them may still land: the title is undone as a whole, once it is known.
  if (judged.some(([, is]) => is === 'wait'))
    return { waits: true, step: { changes: new Map(), sent: [] } }
  const { changes, back } = service.oneEntry
    ? entry(judged, read, service.takeBack !== undefined)
    : { changes: pieces(judged, read, service), back: null }
  return {
    waits: false,
    step: {
      changes,
      sent: judged.map(([one, is]) => ({
        one,
        undone:
          is === 'done' || (is === 'revert' && (back?.has(one.place) ?? true)),
        back: back?.get(one.place) ?? one.before,
      })),
    },
  }
}

const stepsOf = (all: readonly Step[]) => {
  const steps: Step[] = []
  for (const step of all) {
    const last = steps.at(-1)
    if (last && last.changes.size + step.changes.size <= AT_ONCE)
      steps[steps.length - 1] = {
        sent: [...last.sent, ...step.sent],
        changes: new Map([...last.changes, ...step.changes]),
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

/** Takes the next steps of an undo she asked for, under the lease of the
 * run. `over` once it has ended. */
export const continueUndo = Effect.fnUntraced(function* (
  person: Person,
  account: Account,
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
  // A viewing may still get there: it would be missed, or put back twice.
  if (service.plays && (yield* playsOnTheWay(slug, id))) return ended(false)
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
          tried: { times: (record.tried?.times ?? 0) + 1, at: now },
        })
      }),
    ),
  )
  if (!started) return ended(false)
  if (!(yield* readUndo(slug, id))?.sent.length) return ended(true)
  /** What is left to undo, by what the account has now; null when that is not
   * known. */
  const look = Effect.fnUntraced(function* () {
    const there = read
      ? yield* read(slug, null, lease).pipe(
          Effect.catchTag('SourceFailure', (failure) =>
            failed(slug, account, 'read', failure),
          ),
        )
      : undefined
    if (there === null || there === ACCESS_REVOKED) return null
    // What did not come is not known to be gone.
    if (there && service.plays && !there.whole) return null
    if (there?.unanswered) return null
    if (there && (yield* stops(there))) return null
    const record = yield* readUndo(slug, id)
    const lately = yield* playedLately(slug, id)
    const titles = [
      ...Map.groupBy(record?.sent ?? [], ({ title }) =>
        holderOf(title),
      ).values(),
    ].map((sent) => stepOf(service, sent, there ?? null, now, lately))
    return {
      cursor: there?.cursor,
      steps: stepsOf(titles.map(({ step }) => step)),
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
      yield* sentThere(person, service, there, had),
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
  let lookedAgain = false
  while (seen?.steps.length) {
    const { sent, changes } = seen.steps[0]!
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
    const { stayed: also = 0 } = answer
    const refused = new Set(
      answer.leftOut.flatMap((one) => changes.get(one) ?? []),
    )
    const undone = sent.filter(
      ({ one, undone: is }) => is && !refused.has(one.place),
    )
    const over = new Set(sent.map(({ one }) => one.place))
    const kept = yield* saveResult(
      slug,
      account,
      previous,
      oneWrite(commit, () =>
        Effect.gen(function* () {
          const ledger = yield* agreements(slug)
          for (const { one, back } of undone) {
            const row = ledger.get(one.place)
            if (!row) continue
            ledger.set(one.place, {
              ...settled(row, id),
              ...(read && {
                awaiting: awaitingRead(row, id, one.title, {}, time),
              }),
              ...observing(row, id, back),
            })
          }
          yield* keep(slug, ledger)
          const now = yield* readUndo(slug, id)
          if (now)
            yield* write(slug, id, {
              ...now,
              stayed: (now.stayed ?? 0) + sent.length - undone.length + also,
              sent: now.sent.filter(({ place }) => !over.has(place)),
            })
        }),
      ),
    )
    if (!kept) return ended(false)
    done += undone.length
    left += sent.length - undone.length + also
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
  const record = yield* readUndo(slug, service)
  const live = (yield* LiveServices).find(({ id }) => id === service)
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
  `^connected-services/[^/]+/(?:${SERVICE_IDS.join('|')})${SUFFIX.replace('.', '\\.')}$`,
)

/** Deletes every record whose 30 days are over. */
export const expireUndos = Effect.gen(function* () {
  const store = yield* DataStore
  const now = yield* Clock.currentTimeMillis
  const over: string[] = []
  for (const path of yield* store.list('connected-services')) {
    if (path.endsWith('/anilist-before.json')) {
      if (yield* beforeIsOver(path, now)) over.push(path)
      continue
    }
    if (!UNDO_FILE.test(path)) continue
    const record = yield* readAt(path)
    if (record && now >= record.until) over.push(path)
  }
  if (over.length > 0)
    yield* store.transactionFiles(
      { author: ENGINE_AUTHOR, message: 'expire undo of services' },
      () => Effect.forEach(over, (path) => store.remove(path)),
    )
  return { deleted: over.length }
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
