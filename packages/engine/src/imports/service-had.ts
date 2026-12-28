import { Clock, Effect } from 'effect'
import { DataStore, type Author } from '../data/DataStore.ts'
import type { Person } from '../people/Person.ts'
import { engineError } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import type {
  LiveService,
  ServiceChange,
  ServiceRead,
} from '../sources/connected-service.ts'
import { field } from '../sources/json.ts'
import { TRAKT_NUMBERS, traktChanges } from '../sources/trakt-service.ts'
import {
  readServiceList,
  readUnmatched,
  type ServiceEntry,
} from './service-list.ts'
import { limitsOf, readLimits, weigh, writeLimits } from './service-limits.ts'
import { agreements, coverage } from './service-agreement.ts'
import { factsOf } from './service-facts.ts'
import { changeOf, numbered, titlesOf, whole } from './service-titles.ts'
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
  if ((yield* readLimits(slug, service))?.left)
    return { placed, waiting, left, had: new Map<string, ServiceEntry>() }
  const had =
    keys.size === 0 && service === 'trakt'
      ? yield* snapshotEntries(person)
      : new Map(
          [...keys].map((key) => [key, whole(placed.get(key), left.get(key))!]),
        )
  return { placed, waiting, left, had }
})

/** What the Finder wrote there and no read had told of until this one, which
 * does: her list has not got it, and it can be lost all the same. */
export const sentThere = Effect.fnUntraced(function* (
  person: Person,
  service: LiveService,
  read: ServiceRead,
) {
  const { id } = service
  const covered = coverage(service, read)
  const sent = new Map<string, ServiceChange>()
  const { today } = yield* Run
  const told = (all: readonly ServiceChange[]) =>
    titlesOf(
      service,
      { changes: all, cursor: null, whole: true },
      new Map(),
      today,
    ).entries
  for (const [place, row] of yield* agreements(person.slug)) {
    const waits = row.awaiting?.[id]
    const value = row.observed[id] ?? null
    if (
      typeof waits !== 'object' ||
      waits === null ||
      value === null ||
      row.value === null ||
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
  const all = { changes: [...sent.values()], cursor: null, whole: true }
  // As the read it is weighed with: an Episódio is of its show.
  const { changes } = service.episodeIds ? yield* numbered(all) : all
  return {
    entries: told(changes),
    places: new Map(
      [...sent.keys()].map((place, i) => [
        place,
        [...factsOf(told([changes[i]!])[0])],
      ]),
    ),
  }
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
    (yield* hadOn(person, 'trakt')).had,
    limitsOf(kept, { cursor: null, syncedAt: now, failure: null }, now),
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
    )
})
