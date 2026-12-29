import { Clock, Effect } from 'effect'
import { DataStore, type Author } from '../data/DataStore.ts'
import type { Person } from '../people/Person.ts'
import { engineError } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import type {
  LiveService,
  ServiceChange,
  ServiceRead,
  ServiceTitle,
} from '../sources/connected-service.ts'
import { field } from '../sources/json.ts'
import { text } from '../sqlite/row.ts'
import { Sqlite } from '../sqlite/Sqlite.ts'
import { TRAKT_NUMBERS, traktChanges } from '../sources/trakt-service.ts'
import {
  readServiceList,
  readUnmatched,
  type ServiceEntry,
} from './service-list.ts'
import {
  limitsOf,
  readLimits,
  unrecorded,
  weigh,
  writeLimits,
} from './service-limits.ts'
import {
  type Agreement,
  agreements,
  coverage,
  isUnproven,
  mayBeStale,
  ROWS_PER_TURN,
} from './service-agreement.ts'
import { factsOf } from './service-facts.ts'
import { changeOf, keyOf, numbered, titlesOf, whole } from './service-titles.ts'
import { storedImports, TRAKT_API_KIND } from './stored.ts'

// What a Pessoa had on an account before a read (#4232), which is what the read may have lost.

const TRAKT = { id: 'trakt', numbers: TRAKT_NUMBERS } as const

const parsed = (content: Uint8Array): unknown => {
  try {
    return JSON.parse(Buffer.from(content).toString('utf8'))
  } catch {
    // Whoever loads the snapshot says that it does not read.
    return null
  }
}

/** Her list in the snapshot of the last read of her own Trakt. */
const snapshotEntries = Effect.fnUntraced(function* (person: Person) {
  const kept = yield* storedImports(person, TRAKT_API_KIND, (_path, content) =>
    Effect.succeed(parsed(content)),
  )
  const last = kept.at(-1)
  if (typeof last !== 'object' || !last || field(last, 'user') !== 'me')
    return new Map<string, ServiceEntry>()
  const read = yield* numbered({
    changes: traktChanges(last),
    cursor: null,
    whole: true,
  })
  const { entries } = titlesOf(TRAKT, read, new Map(), (yield* Run).today)
  return new Map(entries.map((entry) => [entry.key, entry]))
})

/** What she had on the account, placed or not. A Trakt from before its list
 * was kept has the snapshot of its last read. */
export const hadOn = Effect.fnUntraced(function* (
  person: Person,
  service: LiveService['id'],
  /** What the list has is not of the account that is connected. */
  stayed?: boolean,
) {
  const { slug } = person
  const placed = new Map(
    (yield* readServiceList(slug, service))
      .filter(({ via }) => via === 'account')
      .map((entry) => [entry.key, entry]),
  )
  // A file's wait here too, and get another try.
  const waiting = (yield* readUnmatched(slug)).filter(
    (one) => one.service === service,
  )
  const left = new Map(
    waiting
      .filter(({ entry }) => entry.via === 'account')
      .map((one) => [one.entry.key, one]),
  )
  const keys = new Set([...placed.keys(), ...left.keys()])
  if (stayed ?? (yield* readLimits(slug, service))?.left)
    return { placed, waiting, left, had: new Map<string, ServiceEntry>() }
  const had =
    keys.size === 0 && service === 'trakt'
      ? yield* snapshotEntries(person)
      : new Map(
          [...keys].map((key) => [key, whole(placed.get(key), left.get(key))!]),
        )
  return { placed, waiting, left, had }
})

/** The titles that the read and her list have, by each number of theirs. The
 * service may name one it was sent by a number of its own. */
const namesOf = (
  service: LiveService,
  read: ServiceRead,
  had: ReadonlyMap<string, ServiceEntry>,
) => {
  const names = new Map<string, Map<string | null, ServiceTitle>>()
  const titles: readonly ServiceTitle[] = [
    ...had.values(),
    ...(read.complete ?? []),
    ...read.changes.map(({ title }) => title),
  ]
  for (const title of titles)
    for (const [base, number] of Object.entries(title.ids)) {
      const same = names.get(`${base}:${number}`) ?? new Map()
      names.set(`${base}:${number}`, same.set(keyOf(service, title), title))
    }
  return (title: ServiceTitle) => {
    const all = Object.entries(title.ids).flatMap(([base, number]) => [
      ...(names.get(`${base}:${number}`) ?? []),
    ])
    return [...new Map(all).values()]
  }
}

/** Trakt can show the dropped state and then serve a list from before
 * the send (#5182). Only protect a drop that still stands here. */
const recentDrop = (row: Agreement, service: LiveService, now: number) => {
  const pending = row.awaiting?.['trakt']
  return row.field === 'state' &&
    row.value === 'left' &&
    row.observed['trakt'] === 'left' &&
    typeof pending === 'object' &&
    mayBeStale(row, 'trakt', service.staleMs, now)
    ? pending
    : undefined
}

/** What the Finder wrote there and no read had told of until this one, which
 * does: her list has not got it, and it can be lost all the same. */
export const sentThere = Effect.fnUntraced(function* (
  person: Person,
  service: LiveService,
  read: ServiceRead,
  had: ReadonlyMap<string, ServiceEntry>,
  /** An undo ends by what the account has, and minds all that went there. */
  undoing = false,
) {
  const { id } = service
  const known = namesOf(service, read, had)
  yield* Effect.yieldNow
  const covered = coverage(service, read)
  const now = yield* Clock.currentTimeMillis
  const sent = new Map<string, ServiceChange>()
  const recentDrops = new Set<string>()
  const { today } = yield* Run
  const told = (all: readonly ServiceChange[]) =>
    titlesOf(
      service,
      { changes: all, cursor: null, whole: true },
      new Map(),
      today,
    ).entries
  let turn = 0
  for (const [place, row] of yield* agreements(person.slug)) {
    if (++turn % ROWS_PER_TURN === 0) yield* Effect.yieldNow
    const waits = row.awaiting?.[id]
    const value = row.observed[id] ?? null
    const drop = !undoing && id === 'trakt' && recentDrop(row, service, now)
    if (drop) {
      const [title, other] = known({ kind: 'show', ids: drop.ids })
      const key = title && !other && keyOf(service, title)
      if (key && had.get(key)?.state === 'left') recentDrops.add(key)
    }
    if (
      typeof waits !== 'object' ||
      waits === null ||
      value === null ||
      row.value === null ||
      // Nothing she had is lost with it, and no removal comes of it.
      (!undoing && isUnproven(row, id)) ||
      // It may only not show yet.
      mayBeStale(row, id, service.staleMs, now) ||
      !covered(row)
    )
      continue
    const { ids, season, number } = waits
    sent.set(
      place,
      changeOf(
        { field: row.field, value, at: row.dates?.[id] ?? null },
        {
          kind: row.kind,
          ids,
          ...(season !== undefined && { season }),
          ...(number !== undefined && { number }),
          // Only an entry of an anime site goes without the IMDb number.
          ...(ids['imdb'] === undefined && { anime: true }),
        },
      ),
    )
  }
  yield* Effect.yieldNow
  const all = { changes: [...sent.values()], cursor: null, whole: true }
  // As the read it is weighed with: an Episódio is of its show.
  const { changes } = service.episodeIds ? yield* numbered(all) : all
  const named = [...sent.keys()].flatMap((place, i) => {
    const change = changes[i]!
    const { title } = change
    const same = known(title)
    // An anime of several entries: which one it is cannot be told.
    if (same.length > 1) return []
    const ids = { ...title.ids, ...same[0]?.ids }
    return [[place, { ...change, title: { ...title, ids } }] as const]
  })
  yield* Effect.yieldNow
  const entries = told(named.map(([, change]) => change))
  yield* Effect.yieldNow
  return {
    entries,
    recentDrops,
    places: new Map(
      named.map(([place, change]) => [place, [...factsOf(told([change])[0])]]),
    ),
  }
})

/** What the next snapshot may lose: her list, and what only the last snapshot
 * brought, since the two are read apart. A title a later read already found
 * gone was no secret. */
const hadInSnapshot = Effect.fnUntraced(function* (person: Person) {
  const { slug } = person
  const { had } = yield* hadOn(person, 'trakt')
  const limits = yield* readLimits(slug, 'trakt')
  if (limits?.left) return had
  const last = yield* snapshotEntries(person)
  const extra = [...last].filter(([key]) => !had.has(key))
  if (extra.length === 0) return had
  // What left before the snapshot came back with it.
  const gone = [...(yield* agreements(slug)).values()].flatMap((row) =>
    row.value === null
      ? row.instant >= (limits?.snapshotAt ?? 0)
        ? [row.id]
        : []
      : row.observed['trakt'] === null
        ? [row.id]
        : [],
  )
  const shows = yield* (yield* Sqlite).read((db) =>
    db.all(
      'SELECT serie_id FROM episodios WHERE id IN (SELECT value FROM json_each(?))',
      JSON.stringify(gone),
    ),
  )
  const known = new Set(
    [...gone, ...shows.map((row) => text(row, 'serie_id'))].map(
      (id) => `imdb:${id}`,
    ),
  )
  return new Map([...had, ...extra.filter(([key]) => !known.has(key))])
})

/** Says when her last snapshot came, inside the write that keeps it. */
export const noteSnapshot = Effect.fnUntraced(function* (slug: string) {
  const now = yield* Clock.currentTimeMillis
  const kept = yield* readLimits(slug, 'trakt')
  yield* writeLimits(slug, 'trakt', {
    ...kept,
    ...unrecorded(kept, now),
    since: kept?.since ?? now,
    snapshotAt: now,
  })
})

/** Fails when the new snapshot of her own Trakt has lost too much at once,
 * and keeps the question: the snapshot replaces the one before, with every
 * Fato of it. */
export const guardSnapshot = Effect.fnUntraced(function* (
  person: Person,
  content: Uint8Array,
  author: Author,
) {
  const { slug } = person
  const lists = parsed(content)
  if (typeof lists !== 'object' || !lists) return
  const now = yield* Clock.currentTimeMillis
  const kept = yield* readLimits(slug, 'trakt')
  const weighed = yield* weigh(
    TRAKT,
    person,
    yield* numbered({
      changes: traktChanges(lists),
      cursor: null,
      whole: true,
    }),
    yield* hadInSnapshot(person),
    {
      ...limitsOf(kept, { syncedAt: now }, now),
      ...unrecorded(kept, now),
    },
  )
  if (weighed.stop) {
    const { stop } = weighed
    yield* (yield* DataStore).transaction(
      { author, message: `stop trakt ${slug}` },
      () => writeLimits(slug, 'trakt', stop),
    )
  }
  // Or what she keeps has not gone back yet: the sync does it first.
  if (weighed.stop || weighed.fresh.length > 0)
    return yield* engineError(
      'source_unavailable',
      `muitos títulos sumiram do Trakt de ${person.name} de uma vez; nada foi apagado aqui`,
      'trakt_stopped',
    )
})
