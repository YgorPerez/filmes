import { createHash } from 'node:crypto'
import { Clock, Effect, Schema } from 'effect'
import { DataStore, ENGINE_AUTHOR } from '../data/DataStore.ts'
import { resolvePerson } from '../people/people.ts'
import type { Person } from '../people/Person.ts'
import { engineError } from '../runtime/EngineError.ts'
import { ownSignIn, Run } from '../runtime/Run.ts'
import type {
  LiveService,
  ServiceRead,
  SyncRecord,
} from '../sources/connected-service.ts'
import type { ServiceId } from '../sources/service-ids.ts'
import { type Connection, Sqlite } from '../sqlite/Sqlite.ts'
import {
  agreements,
  compare,
  isOurs,
  keep,
  settled,
  type Ledger,
} from './service-agreement.ts'
import { factOf, factsOf, joined, pick } from './service-facts.ts'
import {
  readServiceList,
  type PlacedEntry,
  type ServiceEntry,
} from './service-list.ts'
import { local, mappedOf, snapshot } from './service-snapshot.ts'
import { keyOf, titlesOf } from './service-titles.ts'

// The limit on what may leave a Pessoa's list on a service at once [service limits] (#4232, spec #4191). A read that has lost
// too much stops there: nothing of it is kept, here or anywhere, and that service is neither read into her data nor written
// to until she says whether it was meant. `connected-services/<slug>/<service>-limits.json` keeps the question, her answer
// and what she asked to have back there.

/** More titles than this gone at once stop the sync of the service. */
const MOST_TITLES = 10
/** So does more than this part of her list there. */
const MOST_OF_LIST = 0.05

/** A single title may always go: in a short list it is more than 5%. */
const tooMany = (titles: number, of: number) =>
  titles > 1 && (titles > MOST_TITLES || titles > of * MOST_OF_LIST)

const Facts = Schema.Array(Schema.String)
const Limits = Schema.Struct({
  /** When this connection was first read, or first sent to. */
  since: Schema.Finite,
  /** Which account it is, signed by the app; absent when nobody can tell. It
   * says nothing to her, and stays out of her export. */
  account: Schema.optionalKey(Schema.String),
  /** She disconnected, and what had come stays hers: the next account may be
   * another one, and has lost nothing. */
  left: Schema.optionalKey(Schema.Literal(true)),
  /** The removals kept back from a `oneEntry` service, and what it had of each
   * title besides. It holds while nothing moves there, and only saves asking
   * for her whole list again: nothing goes by it. */
  withheld: Schema.optionalKey(
    Schema.Struct({
      /** Digest of the cursor of the read it goes by. */
      at: Schema.String,
      /** By the digest of the removal; null when the service did not say. */
      left: Schema.Record(
        Schema.String,
        Schema.NullOr(
          Schema.Struct({
            watched: Schema.Boolean,
            rated: Schema.Boolean,
            state: Schema.Boolean,
          }),
        ),
      ),
    }),
  ),
  /** Her whole list there came once: what it had not is not there. */
  whole: Schema.optionalKey(Schema.Literal(true)),
  /** The titles of it that came in part. */
  partial: Schema.optionalKey(Facts),
  stop: Schema.optionalKey(
    Schema.Struct({
      id: Schema.String,
      at: Schema.Finite,
      titles: Schema.Int,
      of: Schema.Int,
      facts: Facts,
    }),
  ),
  answer: Schema.optionalKey(
    Schema.Struct({
      answer: Schema.Literals(['confirm', 'keep']),
      facts: Facts,
    }),
  ),
  /** When the last snapshot of her own Trakt came. */
  snapshotAt: Schema.optionalKey(Schema.Finite),
  /** When the last play went by the connection she ended, where a play counts:
   * a read of the next one may not have it for an hour. */
  lastPlay: Schema.optionalKey(Schema.Finite),
  /** When the first thing was kept of a connection that already was there
   * (`unrecorded`). Only what the sync adds by itself waits the hour: a Sessão
   * sends its film once, and nothing sends it later. */
  unrecordedAt: Schema.optionalKey(Schema.Finite),
  /** What she keeps and the service has not got back yet. */
  lacking: Schema.optionalKey(Facts),
})
export type Limits = typeof Limits.Type

export type Withheld = NonNullable<Limits['withheld']>

/** For the first thing kept of a connection where a play counts: the release
 * before sent her watches with no record of them, so one may have gone just
 * now, and nobody knows of which title. */
export const unrecorded = (kept: Limits | null, now: number) =>
  kept === null ? { unrecordedAt: now } : {}

/** What tells one thing from another without keeping what it says. */
export const digest = (text: string) =>
  createHash('sha256').update(text).digest('hex').slice(0, 16)

const pathOf = (slug: string, service: ServiceId) =>
  `connected-services/${slug}/${service}-limits.json`
const decode = Schema.decodeUnknownEffect(Schema.fromJsonString(Limits))

export const readLimits = Effect.fnUntraced(function* (
  slug: string,
  service: ServiceId,
) {
  const body = yield* (yield* DataStore).read(pathOf(slug, service))
  if (body === null) return null
  return yield* Effect.mapError(decode(body), () =>
    engineError('invalid_data', 'limites da sincronização inválidos'),
  )
})

/** A document of her services as she exports it. */
export const withoutAccount = Effect.fnUntraced(function* (
  path: string,
  content: Uint8Array,
) {
  if (!path.endsWith('-limits.json')) return content
  const { account: _account, ...limits } = yield* Effect.mapError(
    decode(new TextDecoder().decode(content)),
    () => engineError('invalid_data', 'limites da sincronização inválidos'),
  )
  return new TextEncoder().encode(JSON.stringify(limits) + '\n')
})

export const writeLimits = Effect.fnUntraced(function* (
  slug: string,
  service: ServiceId,
  limits: Limits,
) {
  const store = yield* DataStore
  const body = JSON.stringify(limits) + '\n'
  if ((yield* store.read(pathOf(slug, service))) !== body)
    yield* store.write(pathOf(slug, service), body)
})

export const dropLimits = (slug: string, service: ServiceId) =>
  Effect.flatMap(DataStore, (store) => store.remove(pathOf(slug, service)))

/** Keeps the removals that this run held back, and forgets the others. */
export const keepWithheld = Effect.fnUntraced(function* (
  slug: string,
  service: ServiceId,
  withheld: Withheld | null,
) {
  const kept = yield* readLimits(slug, service)
  if (!kept) return
  const { withheld: _before, ...rest } = kept
  yield* writeLimits(slug, service, { ...rest, ...(withheld && { withheld }) })
})

/** The limits of this connection. A record with no sync yet is of a new one:
 * its 30 days start now, but a question of hers stays open. */
export const limitsOf = (
  kept: Limits | null,
  { syncedAt }: Pick<SyncRecord, 'syncedAt'>,
  now: number,
): Limits => ({ ...kept, since: (syncedAt !== null && kept?.since) || now })

// What a read has lost

/** The facts of each title that the read no longer has. */
function lossesOf(
  had: ReadonlyMap<string, ServiceEntry>,
  entries: readonly ServiceEntry[],
  gone: ReadonlySet<string>,
) {
  const came = new Map(entries.map((entry) => [entry.key, entry]))
  const losses = new Map<string, readonly string[]>()
  for (const [key, before] of had) {
    const after = came.get(key)
    if (after === undefined && !gone.has(key)) continue
    const has = factsOf(after)
    const left = [...factsOf(before)].filter(
      (fact) =>
        !has.has(fact) &&
        // Trakt takes a title off the watchlist once it is watched.
        !(
          fact === `${key} state` &&
          before.state === 'planned' &&
          after?.watched.some((watch) => !watch.ratingOnly)
        ),
    )
    if (left.length > 0) losses.set(key, left)
  }
  return losses
}

/** The facts whose loss is no news: the Finder took them out there, or she
 * took them out here and that has not been sent yet. */
const ownRemovals = Effect.fnUntraced(function* (
  person: Person,
  service: ServiceId,
  sent: ReadonlyMap<string, readonly string[]>,
) {
  const { slug } = person
  const ledger = yield* agreements(slug)
  const placed = (yield* readServiceList(slug, service)).filter(
    ({ via }) => via === 'account',
  )
  const mapped = yield* mappedOf(placed)
  const edited = new Set(
    service === 'trakt'
      ? person.traktEdits?.flatMap(({ removed, film }) =>
          removed ? [factOf(`imdb:${film}`, 'watched')] : [],
        )
      : [],
  )
  return yield* (yield* Sqlite).read((db) =>
    Effect.gen(function* () {
      const facts = new Map<string, string[]>()
      snapshot(db, placed, mapped, { facts })
      const here = yield* local(db, person)
      const own = new Set<string>(edited)
      for (const [place, from] of [...facts, ...sent]) {
        const row = ledger.get(place)
        if (
          row &&
          (row.value === null ||
            row.observed[service] === null ||
            isOurs(row, service, { value: null, at: null }) ||
            (row.observed.finder != null && !here.has(place)))
        )
          for (const fact of from) own.add(fact)
      }
      return own
    }),
  )
})

function keepRecentDrops(
  recentDrops: ReadonlySet<string>,
  there: ReadonlyMap<string, ServiceEntry>,
  entries: ServiceEntry[],
  gone: Set<string>,
) {
  // Keep the confirmed state through an older read, so a disappearance
  // that lasts past the cache window still counts against the original list.
  if (recentDrops.size) {
    const positions = new Map(entries.map(({ key }, i) => [key, i]))
    for (const key of recentDrops) {
      const index = positions.get(key)
      const entry = index === undefined ? undefined : entries[index]
      if (entry?.state || (!entry && !gone.has(key))) continue
      const before = there.get(key)
      const drop =
        before && pick(before, (fact) => fact === factOf(key, 'state'))
      if (!drop) continue
      if (index === undefined) entries.push(drop)
      else entries[index] = joined(entry, drop)
      gone.delete(key)
    }
  }
}

/** What `read` brings against what she had on the `list`, with what the
 * Finder `sent` since, and whether it may go
 * on: `stop` is a question for her, and then nothing of it may be kept. */
export const weigh = Effect.fnUntraced(function* (
  service: Pick<LiveService, 'id' | 'numbers'>,
  person: Person,
  read: ServiceRead,
  list: ReadonlyMap<string, ServiceEntry>,
  kept: Limits,
  sent?: {
    readonly entries: readonly ServiceEntry[]
    readonly recentDrops: ReadonlySet<string>
    readonly places: ReadonlyMap<string, readonly string[]>
  },
) {
  const lacking = new Set(kept.lacking)
  const had = new Map(list)
  for (const entry of sent?.entries ?? []) {
    const known = had.get(entry.key)
    const has = factsOf(known)
    const own = pick(entry, (fact) => !has.has(fact))
    if (own) had.set(entry.key, joined(known, own))
  }
  // Without what the Finder keeps for her: the account had lost it before.
  const there = new Map(
    [...had].flatMap(([key, entry]) => {
      const own = lacking.size
        ? pick(entry, (fact) => !lacking.has(fact))
        : entry
      return own ? [[key, own] as const] : []
    }),
  )
  const { today } = yield* Run
  yield* Effect.yieldNow
  const { entries, gone } = titlesOf(service, read, there, today)
  if (sent) keepRecentDrops(sent.recentDrops, there, entries, gone)
  yield* Effect.yieldNow
  const { answer, stop, left: _left, lacking: _before, ...rest } = kept
  const answered = new Set(answer?.facts)
  const keeps = answer?.answer === 'keep'
  const losses = lossesOf(there, entries, gone)
  yield* Effect.yieldNow
  const news = new Set<string>()
  for (const [key, left] of losses) {
    if (left.some((fact) => !answered.has(fact))) news.add(key)
    if (keeps)
      for (const fact of left) if (answered.has(fact)) lacking.add(fact)
  }
  if (tooMany(news.size, there.size)) {
    const own = yield* ownRemovals(
      person,
      service.id,
      sent?.places ?? new Map(),
    )
    for (const [key, left] of losses) {
      const rest = left.filter((fact) => !own.has(fact))
      if (rest.length === left.length) continue
      // The state a title has by itself goes with the last thing of it.
      const { state } = there.get(key)!
      const follows =
        rest.length === 1 &&
        rest[0] === factOf(key, 'state') &&
        (state === 'watching' || state === 'completed')
      if (rest.length > 0 && !follows) {
        losses.set(key, rest)
        if (rest.every((fact) => answered.has(fact))) news.delete(key)
      } else {
        news.delete(key)
        losses.delete(key)
      }
    }
  }
  if (tooMany(news.size, there.size)) {
    // With what an earlier answer was about: this one is for all of it.
    const facts = [...losses.values()].flat().toSorted()
    const id = digest(facts.join('\n'))
    const at = stop?.id === id ? stop.at : yield* Clock.currentTimeMillis
    return {
      stop: {
        ...rest,
        ...(kept.lacking && { lacking: kept.lacking }),
        stop: { id, at, titles: losses.size, of: there.size, facts },
      } satisfies Limits,
    }
  }
  // It is there again: nothing to give back.
  for (const entry of entries)
    for (const fact of factsOf(entry)) lacking.delete(fact)
  const fresh = [...lacking].filter((fact) => !kept.lacking?.includes(fact))
  const all = new Map(entries.map((entry) => [entry.key, entry]))
  if (lacking.size > 0)
    for (const key of new Set([...all.keys(), ...gone])) {
      const before = had.get(key)
      const own = before && pick(before, (fact) => lacking.has(fact))
      if (!own) continue
      all.set(key, joined(all.get(key), own))
      gone.delete(key)
    }
  const complete = new Set(
    (read.complete ?? []).map((title) => keyOf(service, title)),
  )
  const partial = [
    ...(read.whole
      ? (kept.partial ?? []).filter((key) => read.withheld?.includes(key))
      : (kept.partial ?? [])),
    ...(read.whole && read.complete ? entries.map(({ key }) => key) : []),
  ].filter((key) => !complete.has(key))
  const { partial: _partial, ...known } = rest
  return {
    stop: null,
    entries: [...all.values()],
    gone,
    /** The facts she keeps as of this read. */
    fresh,
    limits: {
      ...known,
      ...(read.whole && { whole: true as const }),
      ...(partial.length > 0 && { partial }),
      ...(lacking.size > 0 && { lacking: [...lacking] }),
    } satisfies Limits,
  }
})

/** Says in the agreement that the account lacks what she keeps, so that the
 * next run sends it back. `list` is hers of the service, with it. Inside the
 * write of the read. */
export const giveBack = Effect.fnUntraced(function* (
  db: Connection,
  person: Person,
  service: ServiceId,
  list: readonly PlacedEntry[],
  fresh: readonly string[],
  mapped: Parameters<typeof snapshot>[2],
) {
  const now = yield* Clock.currentTimeMillis
  const wanted = new Set(fresh)
  const facts = new Map<string, string[]>()
  const was = snapshot(db, list, mapped, { facts })
  const ledger = yield* agreements(person.slug)
  // A list read before the first agreement has no row there yet.
  const first: Ledger = new Map()
  compare(first, service, was, now)
  const here = yield* local(db, person)
  for (const [place, from] of facts) {
    if (!from.some((fact) => wanted.has(fact))) continue
    const saved = ledger.get(place)
    const row = saved ?? first.get(place)
    if (!row || row.value === null) continue
    const { [service]: _waits, ...awaiting } = row.awaiting ?? {}
    ledger.set(place, {
      ...settled(row, service),
      awaiting,
      observed: {
        ...row.observed,
        ...(!saved && { finder: here.get(place)?.value ?? null }),
        [service]: null,
      },
    })
  }
  yield* keep(person.slug, ledger)
})

/** What she says of a stopped service: `confirm` lets the deletion go on,
 * and `keep` gives what left back to the service. `stop` is the question she
 * saw: another one by now is asked again. The next sync does it. */
export const answerServiceStop = Effect.fnUntraced(function* (input: {
  readonly person: string
  readonly service: ServiceId
  readonly stop: string
  readonly answer: 'confirm' | 'keep'
}) {
  yield* ownSignIn
  const { slug } = yield* resolvePerson(input.person)
  const { service, answer } = input
  return yield* (yield* DataStore).transaction(
    { author: ENGINE_AUTHOR, message: `answer ${service} ${slug}` },
    () =>
      Effect.gen(function* () {
        const limits = yield* readLimits(slug, service)
        if (limits?.stop?.id !== input.stop)
          return yield* engineError(
            'invalid_usage',
            'o que sumiu desse serviço mudou; veja de novo antes de responder',
          )
        const { stop, ...rest } = limits
        yield* writeLimits(slug, service, {
          ...rest,
          answer: { answer, facts: stop.facts },
        })
        return { service, answer, titles: stop.titles }
      }),
  )
})
