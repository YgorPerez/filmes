import { Clock, Effect, Layer, Schema } from 'effect'
import { DataStore, ENGINE_AUTHOR } from '../data/DataStore.ts'
import { sleepWithoutHolding } from '../data/transfer.ts'
import { resolvePerson } from '../people/people.ts'
import { childAgeOn } from '../people/Person.ts'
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
import { type ServiceId, SERVICE_IDS } from '../sources/service-ids.ts'
import {
  agreements,
  awaitingRead,
  Field,
  keep,
  LEASE_MS,
  observing,
  sending,
  settled,
  Try,
  Value,
  wrote,
  type Agreement,
  type Ledger,
  type Observation,
} from './service-agreement.ts'
import { claim, failed, saveResult, type Account } from './service-lease.ts'
import { changeOf } from './service-titles.ts'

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
/** Changes in one write of an undo: what an interruption repeats. */
const AT_ONCE = 200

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
})
type Sent = typeof Sent.Type
const UndoFile = Schema.Struct({
  until: Schema.Finite,
  /** She asked for it, and it has not ended. */
  running: Schema.optionalKey(Schema.Literal(true)),
  /** The agreement already holds back what she undid. */
  holding: Schema.optionalKey(Schema.Literal(true)),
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

const write = Effect.fnUntraced(function* (
  slug: string,
  service: ServiceId,
  record: UndoRecord,
) {
  const store = yield* DataStore
  if (record.sent.length > 0)
    yield* store.write(pathOf(slug, service), JSON.stringify(record) + '\n')
  else yield* store.remove(pathOf(slug, service))
})

export const dropUndo = (slug: string, service: ServiceId) =>
  Effect.flatMap(DataStore, (store) => store.remove(pathOf(slug, service)))

/** What the title is held by there: an Episódio's show or entry. */
const holderOf = ({ ids }: Pick<ServiceTitle, 'ids'>) =>
  // A later send may know more of its numbers, but never another one of these.
  ids.imdb ?? Object.entries(ids).flat().slice(0, 2).join(':')

/** A change that is about to go out. */
export interface Sending {
  readonly place: string
  readonly row: Agreement
  readonly title: ServiceTitle
  /** Every number the service has for it. */
  readonly ids: ServiceTitle['ids']
  readonly before: Pick<Observation, 'value' | 'at'>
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
  for (const { place, row, title, ids, before, ...is } of sends) {
    const { value, at } = row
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
        ? known
        : {
            place,
            field: row.field,
            before: { value: before.value, at: before.at },
            ...((is.created || created.has(holderOf(named))) && {
              created: true as const,
            }),
            ...(is.unknown && { unknown: true as const }),
          }),
      title: named,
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

// Undoing

const FIELD = {
  watched: 'watched',
  unwatched: 'watched',
  rated: 'rated',
  unrated: 'rated',
  state: 'state',
  unlisted: 'state',
} as const

const told = (change: ServiceChange) => ({
  value:
    change.change === 'rated'
      ? change.rating
      : change.change === 'state'
        ? change.state
        : change.change === 'watched'
          ? ('watched' as const)
          : null,
  at: 'at' in change ? change.at : null,
})

const shares = (a: Pick<ServiceTitle, 'ids'>, b: Pick<ServiceTitle, 'ids'>) => {
  const bases = Object.keys(a.ids) as (keyof ServiceTitle['ids'])[]
  const shared = bases.find((base) => b.ids[base] !== undefined)
  return shared !== undefined && a.ids[shared] === b.ids[shared]
}

/** The season of an Episódio: an entry of an anime site may leave out its
 * only one. */
const seasonOf = ({ season, number }: ServiceTitle) =>
  number === undefined ? undefined : (season ?? 1)

/** What to do with each send: put back what was there, count it as undone,
 * leave what she has there now, or ask again later. */
function verdictOf(one: Sent, read: ServiceRead | null, now: number) {
  if (read === null) return 'revert'
  const { title, before, tries, field } = one
  const there = read.changes.filter(
    (change) =>
      FIELD[change.change] === field &&
      change.title.kind === title.kind &&
      change.title.number === title.number &&
      seasonOf(change.title) === seasonOf(title) &&
      shares(change.title, title),
  )
  const all = read.complete
    ? read.complete.some((other) => shares(other, title)) ||
      (read.whole && !read.changes.some((other) => shares(other.title, title)))
    : read.whole
  if (there.length === 0 && !all) return 'wait'
  const has = there.length > 0 ? there.map(told) : [{ value: null, at: null }]
  if (has.every(({ value }) => value === before.value)) {
    // A write nobody answered may still land.
    const last = tries.at(-1)?.time ?? 0
    return one.open && now < last + LEASE_MS ? 'wait' : 'done'
  }
  return !one.unknown && has.every((value) => wrote(tries, field, value))
    ? 'revert'
    : 'leave'
}

interface Step {
  readonly sent: readonly (Sent & { readonly undone: boolean })[]
  readonly changes: ReadonlyMap<ServiceChange, string | null>
}

/** The sends of one title, whole: with nothing of hers left in a title the
 * Finder put there, the title goes too. Null when one of them has to wait. */
function stepOf(
  sent: readonly Sent[],
  read: ServiceRead | null,
  now: number,
): { step: Step; waits: readonly Sent[] } {
  const verdicts = sent.map((one) => [one, verdictOf(one, read, now)] as const)
  const changes = new Map<ServiceChange, string | null>()
  for (const [one, verdict] of verdicts)
    if (verdict === 'revert')
      changes.set(
        changeOf({ ...one.before, field: one.field }, one.title),
        one.place,
      )
  const waits = verdicts.flatMap(([one, is]) => (is === 'wait' ? [one] : []))
  const [first] = sent
  if (
    first?.created &&
    (first.title.kind !== 'episode' || first.title.number !== undefined) &&
    verdicts.every(([, is]) => is === 'revert' || is === 'done')
  ) {
    const { kind, ids, anime } = first.title
    const others = read?.changes.filter(
      ({ change, title }) =>
        shares(title, first.title) &&
        !sent.some(
          (one) =>
            one.field === FIELD[change] &&
            one.title.kind === title.kind &&
            one.title.number === title.number &&
            seasonOf(one.title) === seasonOf(title),
        ),
    )
    // Some services put a title in a list by themselves when a watch comes.
    const byItself = others?.every(
      (change) =>
        change.change === 'state' &&
        (change.state === 'watching' || change.state === 'completed'),
    )
    const listed = sent.some(({ field }) => field === 'state')
    if (others === undefined ? !listed : others.length > 0 && byItself)
      changes.set(
        {
          change: 'unlisted',
          title: {
            kind: kind === 'film' ? 'film' : 'show',
            ids,
            ...(anime && { anime }),
          },
        },
        null,
      )
  }
  return {
    waits,
    step: {
      changes,
      sent: verdicts.flatMap(([one, is]) =>
        is === 'wait' ? [] : [{ ...one, undone: is !== 'leave' }],
      ),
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
 * run. True once it has ended. */
export const continueUndo = Effect.fnUntraced(function* (
  slug: string,
  account: Account,
) {
  const { service, lease } = account
  const { id, read } = service
  const now = yield* Clock.currentTimeMillis
  const previous = { ...account.previous, triedAt: now }
  const store = yield* DataStore
  const commit = { author: ENGINE_AUTHOR, message: `undo ${id} ${slug}` }
  let done = 0
  let left = 0
  const ended = (over: boolean) => ({ over, undone: done, left })
  const started = yield* saveResult(
    slug,
    account,
    previous,
    store.transaction(commit, () =>
      Effect.gen(function* () {
        const record = yield* readUndo(slug, id)
        if (record === null) return
        const ledger = yield* agreements(slug)
        hold(ledger, id, record)
        yield* keep(slug, ledger)
        yield* write(slug, id, { ...record, running: true, holding: true })
      }),
    ),
  )
  const record = yield* readUndo(slug, id)
  if (!started) return ended(false)
  if (record === null) return ended(true)
  const there = read
    ? yield* read(slug, null, lease).pipe(
        Effect.catchTag('SourceFailure', (failure) =>
          failed(slug, account, 'read', failure),
        ),
      )
    : undefined
  if (there === null || there === ACCESS_REVOKED) return ended(false)
  const titles = [
    ...Map.groupBy(record.sent, ({ title }) => holderOf(title)).values(),
  ].map((sent) => stepOf(sent, there ?? null, now))
  for (const { sent, changes } of stepsOf(titles.map(({ step }) => step))) {
    const time = yield* Clock.currentTimeMillis
    const places = new Set(changes.values())
    if (changes.size > 0) {
      const held = yield* saveResult(
        slug,
        account,
        previous,
        store.transaction(commit, () =>
          Effect.gen(function* () {
            const ledger = yield* agreements(slug)
            for (const { place, title, before } of sent) {
              const row = ledger.get(place)
              if (row && places.has(place))
                ledger.set(place, sending(row, id, before, time, title, {}))
            }
            yield* keep(slug, ledger)
          }),
        ),
      )
      if (!held) return ended(false)
    }
    const answer =
      changes.size > 0
        ? yield* service
            .write(slug, [...changes.keys()], lease)
            .pipe(
              Effect.catchTag('SourceFailure', (failure) =>
                failed(slug, account, 'send', failure),
              ),
            )
        : { leftOut: [] }
    if (answer === null || answer === ACCESS_REVOKED) return ended(false)
    const refused = new Set(answer.leftOut.map((one) => changes.get(one)))
    const undone = sent.filter((one) => one.undone && !refused.has(one.place))
    const over = new Set(sent.map(({ place }) => place))
    const kept = yield* saveResult(
      slug,
      account,
      previous,
      store.transaction(commit, () =>
        Effect.gen(function* () {
          const ledger = yield* agreements(slug)
          for (const { place, title, before } of undone) {
            const row = ledger.get(place)
            if (!row) continue
            ledger.set(place, {
              ...settled(row, id),
              ...(read && { awaiting: awaitingRead(row, id, title, {}) }),
              ...observing(row, id, before),
            })
          }
          yield* keep(slug, ledger)
          const now = yield* readUndo(slug, id)
          if (now)
            yield* write(slug, id, {
              ...now,
              sent: now.sent.filter(({ place }) => !over.has(place)),
            })
        }),
      ),
    )
    if (!kept) return ended(false)
    done += undone.length
    left += sent.length - undone.length
  }
  return ended(titles.every(({ waits }) => waits.length === 0))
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
        if (record) yield* write(slug, service.id, { ...record, running: true })
        return record !== null
      }),
  )
  if (!asked) return { status: 'nothing' } satisfies ServiceUndo
  const now = yield* Clock.currentTimeMillis
  const running: ServiceUndo = { status: 'running' }
  return yield* Effect.gen(function* () {
    const held = yield* claim(slug, service, now, true)
    if (held === null || held === 'busy') return running
    const { over, undone, left } = yield* continueUndo(slug, held)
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

/** Once as the process starts and once a day, whether or not she comes. */
export const undoExpiryLayer = Layer.effectDiscard(
  Effect.forkScoped(
    Effect.forever(
      expireUndos.pipe(
        Effect.catchCause((cause) =>
          Effect.logError('undo expiry failed', cause),
        ),
        Effect.andThen(sleepWithoutHolding(DAY_MS)),
      ),
    ),
  ),
)
