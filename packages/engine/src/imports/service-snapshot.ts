import {
  outsideEntriesOf,
  type OutsideEntry,
} from '../catalog/anime-entries.ts'
import { Effect } from 'effect'
import { readHistory } from '../episodes/facts.ts'
import { readShowStates } from '../episodes/show-states.ts'
import {
  finderSource,
  items,
  type Person,
  type Seen,
} from '../people/Person.ts'
import { factOf } from './service-facts.ts'
import { SERVICE_NAMES, type ServiceId } from '../sources/service-ids.ts'
import { text } from '../sqlite/row.ts'
import type { Connection } from '../sqlite/Sqlite.ts'
import { key, type Observation, type Snapshot } from './service-agreement.ts'
import {
  byTitle,
  latest,
  showFacts,
  showStanding,
  type PlacedEntry,
} from './service-list.ts'
import { lastWatched } from './service-titles.ts'

// What a Pessoa has now, in the Finder and on an account, in the terms of the agreement (`service-agreement.ts`).

export type PriorScore = { service: ServiceId; rating: number }

// A service has one watch and one rating per title. Earlier diary
// entries are independent, and the newest watch can be unrated.
export function currentSeen(db: Connection, seen: readonly Seen[]) {
  const { shown } = db.releases()
  const watched = new Map<string, Seen>()
  const rated = new Map<string, Seen>()
  for (const line of seen) {
    if (line.private || line.pairwise) continue
    const id = shown(line.target)
    const watch = watched.get(id)
    if (!watch || (line.watched ?? '') >= (watch.watched ?? ''))
      watched.set(id, line)
    if (line.rating === null) continue
    const score = rated.get(id)
    const date = line.edited ?? line.date
    const previous = score?.edited ?? score?.date
    if (
      !previous ||
      date > previous ||
      (date === previous && (line.watched ?? '') >= (score?.watched ?? ''))
    )
      rated.set(id, line)
  }
  return { watched, rated }
}

/** The titles of the agreement that the Catálogo has no more: `local` tells
 * nothing of their Notas and states, and nobody took them out. */
export const outOfCatalog = Effect.fnUntraced(function* (
  db: Connection,
  ledger: ReadonlyMap<string, Pick<Observation, 'id' | 'kind'>>,
) {
  const ids = new Set(
    [...ledger.values()].flatMap(({ id, kind }) =>
      kind === 'episode' ? [] : [id],
    ),
  )
  const rows = yield* db.all(
    'SELECT value AS id FROM json_each(?) WHERE value NOT IN (SELECT id FROM filmes)',
    JSON.stringify([...ids]),
  )
  return new Set(rows.map((row) => text(row, 'id')))
})

export const local = Effect.fnUntraced(function* (
  db: Connection,
  person: Person,
  ownOnly = false,
  overrides?: Map<string, PriorScore>,
) {
  const { shown, shownEpisode } = db.releases()
  const result: Snapshot = new Map()
  const add = (item: Observation) => result.set(key(item), item)
  const ratedAt = (source: string, target: string, day: string | null) => {
    const at =
      source === finderSource ? person.playbackRatings?.get(target) : undefined
    return at === undefined ? day : new Date(at).toISOString()
  }
  const seen = yield* items(person, 'seen')
  const current = currentSeen(db, seen)
  const ids = [
    ...seen.map((line) => shown(line.target)),
    ...person.watchlist.map((line) => shown(line.film)),
  ]
  const rows = yield* db.all(
    'SELECT id,kind FROM filmes WHERE id IN (SELECT value FROM json_each(?))',
    JSON.stringify(ids),
  )
  const kinds = new Map(
    rows.map((row) => [
      text(row, 'id'),
      text(row, 'kind') === 'show' ? ('show' as const) : ('film' as const),
    ]),
  )
  for (const line of seen) {
    const id = shown(line.target)
    const kind = kinds.get(id)
    if (!kind || line.private || line.pairwise) continue
    if (kind === 'film' && current.watched.get(id) === line)
      add({
        id,
        kind,
        field: 'watched',
        value: 'watched',
        at: line.watched ?? null,
      })
    if (line.rating !== null && current.rated.get(id) === line)
      add({
        id,
        kind,
        field: 'rated',
        value: Math.round(line.rating * 2),
        at: ratedAt(
          line.source,
          line.target + ':' + line.watched,
          line.edited ?? line.date,
        ),
      })
  }
  for (const line of person.watchlist) {
    const id = shown(line.film)
    const kind = kinds.get(id)
    if (kind) add({ id, kind, field: 'state', value: 'planned', at: line.date })
  }
  for (const line of yield* readHistory(person.slug)) {
    const remoteWatch = Object.values(SERVICE_NAMES).some((name) =>
      line.source.startsWith(name + ' de '),
    )
    const id = shownEpisode(line.episode)
    if (line.replacedRating) overrides?.set('rated ' + id, line.replacedRating)
    const at = line.undated ? null : line.date
    if (!line.ratingOnly && (!ownOnly || !remoteWatch))
      add({ id, kind: 'episode', field: 'watched', value: 'watched', at })
    if (
      line.rating !== null &&
      (!ownOnly || !line.ratingService || line.ratingService === 'finder')
    )
      add({
        id,
        kind: 'episode',
        field: 'rated',
        value: Math.round(line.rating),
        at: ratedAt(
          line.source,
          line.episode,
          line.ratedOn ?? (remoteWatch ? null : at),
        ),
      })
  }
  for (const mark of yield* readShowStates(person.slug))
    if (!ownOnly || !mark.source)
      add({
        id: shown(mark.show),
        kind: 'show',
        field: 'state',
        value: mark.state,
        at: new Date(mark.at).toISOString(),
      })
  return result
})

export function episodeFacts(
  entry: PlacedEntry,
  shownEpisode: (episode: string) => string,
  add: (item: Observation, fact: string) => void,
) {
  for (const watch of entry.watched) {
    const { episodes, rating, ratedAt, ratingOnly } = watch
    for (const episode of episodes ?? []) {
      if (rating !== undefined)
        add(
          {
            id: shownEpisode(episode),
            kind: 'episode',
            field: 'rated',
            value: rating,
            at: ratedAt ?? null,
          },
          factOf(entry.key, 'rated', watch),
        )
      if (ratingOnly) continue
      add(
        {
          id: shownEpisode(episode),
          kind: 'episode',
          field: 'watched',
          value: 'watched',
          at: lastWatched(watch),
        },
        factOf(entry.key, 'watched', watch),
      )
    }
  }
}

/** What `entries` of a service say, by the agreement's places. `lacking` are
 * the facts the Finder keeps and the account no longer has; `facts` hears
 * which ones each place comes from. */
export function snapshot(
  db: Connection,
  entries: readonly PlacedEntry[],
  mapped: ReadonlyMap<string, readonly OutsideEntry[]>,
  {
    lacking,
    facts,
  }: {
    lacking?: ReadonlySet<string>
    facts?: Map<string, string[]>
  } = {},
) {
  const { shownEpisode } = db.releases()
  const result: Snapshot = new Map()
  const add = (item: Observation, fact?: string) => {
    const place = key(item)
    if (fact !== undefined) {
      facts?.set(place, [...(facts.get(place) ?? []), fact])
      if (lacking?.has(fact)) return
    }
    result.set(place, item)
  }
  for (const [id, group] of byTitle(db, entries)) {
    // The title-level result is what the Finder itself displays. Sites that
    // split a show receive each entry under its own mapped number below.
    const parts = group.toSorted((a, b) => a.key.localeCompare(b.key))
    const split =
      (mapped.get(id)?.length ?? 0) > 1 &&
      parts.some((entry) => entry.as === 'show' && entry.anime)
    if (split) {
      const rated = parts.filter((entry) => entry.rating !== undefined)
      const score = showFacts(id, parts, false).find(
        (fact) => fact.table === 'notas',
      )?.rating
      if (score !== undefined)
        add({
          id,
          kind: 'show',
          field: 'rated',
          value: Math.round(score * 2),
          at: latest(rated.map((entry) => entry.ratedAt ?? entry.stateAt)),
        })
      const standing = showStanding(parts)
      const watching = parts.filter((entry) => entry.state === 'watching')
      const completed = parts.filter((entry) => entry.state === 'completed')
      if (standing)
        add({
          id,
          kind: 'show',
          field: 'state',
          value: standing.state,
          at: standing.at,
        })
      else if (watching.length || completed.length)
        add({
          id,
          kind: 'show',
          field: 'state',
          value: watching.length ? 'watching' : 'completed',
          at: latest(
            (watching.length ? watching : completed).map(
              (entry) => entry.stateAt,
            ),
          ),
        })
    }
    for (const entry of parts) {
      const kind = entry.as
      const outside = mapped
        .get(id)
        ?.filter((candidate) =>
          candidate.sites.some(
            (site) => site.site + ':' + site.id === entry.key,
          ),
        )
      const part =
        split && outside?.length === 1 ? partKey(outside[0]!) : undefined
      if ((!split || part) && entry.rating !== undefined)
        add(
          {
            id,
            kind,
            field: 'rated',
            ...(part && { part }),
            value: entry.rating,
            at: entry.ratedAt ?? null,
          },
          factOf(entry.key, 'rated'),
        )
      if ((!split || part) && entry.state !== undefined)
        add(
          {
            id,
            kind,
            field: 'state',
            ...(part && { part }),
            value: entry.state,
            at: entry.stateAt ?? null,
          },
          factOf(entry.key, 'state'),
        )
      if (kind === 'film')
        for (const watch of entry.watched)
          add(
            {
              id,
              kind,
              field: 'watched',
              value: 'watched',
              at: lastWatched(watch),
            },
            factOf(entry.key, 'watched', watch),
          )
      episodeFacts(entry, shownEpisode, add)
    }
  }
  return result
}

/** The outside entries of the shows an anime site splits, which `snapshot`
 * needs. Read before a write starts. */
export const mappedOf = Effect.fnUntraced(function* (
  entries: Iterable<PlacedEntry>,
  mapped = new Map<string, readonly OutsideEntry[]>(),
) {
  for (const { anime, as, title } of entries)
    if (anime && as === 'show' && !mapped.has(title)) {
      // An account has hundreds of shows: the rest of the server goes between.
      yield* Effect.yieldNow
      mapped.set(title, yield* outsideEntriesOf(title))
    }
  return mapped
})

// An entry has different numbers on different sites. The same map row
// supplies both its stable identity for comparison and the recipient ID.
export const partKey = (entry: OutsideEntry) =>
  entry.sites.map((site) => site.site + ':' + site.id).toSorted()[0]
