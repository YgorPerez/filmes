// "Amigos que viram" (#600, map #459): on a film's page, what the Pessoas
// she follows left public in the Diário about the film. One entry per
// Pessoa, her latest in the Diário's order (the day she watched it, the
// ones she does not remember last, then the order she wrote them), so a
// Revisão replaces the first watch. The average of their Notas comes with
// 2 or more. It reads the derived tables (`follows`, `diary_entries`) and
// asks the visibility rule about each entry, like the Feed (#598): a
// private entry, a closed Perfil and a Bloqueio keep it out.

import { Effect } from 'effect'
import type { DataStore } from '../data/DataStore.ts'
import { readPersonBySlug } from '../people/people.ts'
import type { Environment } from '../runtime/Environment.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'
import type { FeedPerson } from './feed.ts'
import { visibilityFor, type Viewer, type Visibility } from './visibility.ts'

export interface FriendsWatchedInput {
  /** The film's Catalog id (tt...). */
  readonly film: string
  /** Quem olha; `null` follows no one. */
  readonly viewer: Viewer
}

export interface FriendEntry {
  readonly id: string
  readonly watched: string | null
  readonly rating: number | null
  readonly rewatched: boolean
  /** The Resenha whole; the screen shows its start. */
  readonly writeup: string | null
  readonly spoiler: boolean
}

export interface FriendWatched {
  readonly person: FeedPerson
  readonly entry: FriendEntry
}

/** Amigos que viram [friends watched]. */
export interface FriendsWatched {
  readonly film: string
  /** Newest first. */
  readonly friends: readonly FriendWatched[]
  /** The average of their Notas, one decimal, with 2 or more; else null. */
  readonly average: number | null
}

interface Row {
  readonly owner: string
  readonly key: string
  readonly entry: FriendEntry
}

const text = (value: unknown) => (typeof value === 'string' ? value : null)

/** The Diário's order, newest first: the watched day, then the number of
 * the id (the order she wrote them). */
const keyOf = (watched: string | null, id: string) =>
  `${watched ?? ''} ${id.replace(/\d+$/, (n) => n.padStart(9, '0'))}`

const toRow = (row: Record<string, unknown>): Row => {
  const id = String(row['id'])
  const watched = text(row['watched'])
  const rating = row['rating']
  return {
    owner: String(row['person']),
    key: keyOf(watched, id),
    entry: {
      id,
      watched,
      rating: typeof rating === 'number' ? rating : null,
      rewatched: row['rewatched'] === 1,
      writeup: text(row['writeup']),
      spoiler: row['spoiler'] === 1,
    },
  }
}

/** The entries of the film by whom the viewer follows that the rule lets
 * through, the latest of each Pessoa, newest first. */
const latestVisible = (
  db: Connection,
  rule: Visibility,
  viewer: string,
  film: string,
) =>
  Effect.map(
    db.all(
      `SELECT d.id, d.person, d.watched, d.rating, d.rewatched, d.writeup,
              d.spoiler, d.visibility
         FROM diary_entries d
         JOIN follows f ON f.followed = d.person AND f.follower = ?
        WHERE d.film_id = ?`,
      viewer,
      film,
    ),
    (rows) => {
      const seen = rows.filter((row) =>
        rule.canSee({
          owner: String(row['person']),
          visibility: row['visibility'] === 'private' ? 'private' : 'public',
          hidden: false,
        }),
      )
      const latest = new Map<string, Row>()
      for (const row of seen.map(toRow)) {
        const kept = latest.get(row.owner)
        if (kept === undefined || kept.key < row.key) latest.set(row.owner, row)
      }
      return [...latest.values()].toSorted((a, b) => (a.key < b.key ? 1 : -1))
    },
  )

/** The average of the Notas, one decimal, with 2 or more. */
const averageOf = (rows: readonly Row[]): number | null => {
  const ratings = rows.flatMap((row) =>
    row.entry.rating === null ? [] : [row.entry.rating],
  )
  if (ratings.length < 2) return null
  const sum = ratings.reduce((a, b) => a + b, 0)
  return Math.round((sum / ratings.length) * 10) / 10
}

/** What the Pessoas the viewer follows left public about `film`. */
export const friendsWatched = (
  input: FriendsWatchedInput,
): Effect.Effect<
  FriendsWatched,
  EngineError | SqliteError,
  DataStore | Environment | Sqlite
> =>
  Effect.gen(function* () {
    const { film, viewer } = input
    if (viewer === null) return { film, friends: [], average: null }
    const rule = yield* visibilityFor(viewer)
    const sqlite = yield* Sqlite
    const rows = yield* sqlite.read((db) =>
      latestVisible(db, rule, viewer, film),
    )
    const friends = yield* Effect.forEach(rows, (row) =>
      Effect.map(readPersonBySlug(row.owner), (person) => ({
        person: { handle: row.owner, name: person.name },
        entry: row.entry,
      })),
    )
    return { film, friends, average: averageOf(rows) }
  })
