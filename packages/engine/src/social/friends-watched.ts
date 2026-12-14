// "Amigos que viram" (#600, map #459; from the Histórico since #1744, map
// #1740): on a film's page, the latest watch of the film in the Histórico of
// each Pessoa she follows, as the viewer may see it (`history`, which asks
// the visibility rule: a "só eu" watch, a closed Perfil, a Bloqueio, a
// Histórico off the Perfil keep it out), so a Revisão replaces the first
// watch. Newest first, the ones without a day last. The average of their
// Notas comes with 2 or more.

import { Effect } from 'effect'
import type { DataStore } from '../data/DataStore.ts'
import { readPersonBySlug } from '../people/people.ts'
import type { Environment } from '../runtime/Environment.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import { Sqlite, type SqliteError } from '../sqlite/Sqlite.ts'
import type { FeedPerson } from './feed.ts'
import { wholeHistory } from './history.ts'
import type { HistoryItem } from './history.ts'
import type { Viewer } from './visibility.ts'

export interface FriendsWatchedInput {
  /** The film's Catalog id (tt...). */
  readonly film: string
  /** Quem olha; `null` follows no one. */
  readonly viewer: Viewer
}

export interface FriendEntry {
  /** A former Diário entry's id (#1744), else the watch's Fato: what its
   * page names. */
  readonly id: string
  /** What a Curtida or a comment names. */
  readonly target: string
  readonly watched: string | null
  readonly rating: number | null
  readonly rewatched: boolean
  /** What she wrote, whole; the screen shows its start. */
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

const DIARY = 'diary:'

const toRow = (owner: string, item: HistoryItem): Row => ({
  owner,
  key: `${item.day ?? ''} ${item.recorded} ${item.id}`,
  entry: {
    id: item.target.startsWith(DIARY)
      ? item.target.slice(DIARY.length)
      : item.id,
    target: item.target,
    watched: item.day,
    rating: item.rating,
    rewatched: item.rewatch,
    writeup: item.text,
    spoiler: item.spoiler,
  },
})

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
    const followed = yield* (yield* Sqlite).read((db) =>
      db.all('SELECT followed FROM follows WHERE follower = ?', viewer),
    )
    const rows: Row[] = []
    for (const row of followed) {
      const owner = String(row['followed'])
      const latest = (yield* wholeHistory(owner, viewer)).find(
        (item) => item.film === film,
      )
      if (latest !== undefined) rows.push(toRow(owner, latest))
    }
    rows.sort((a, b) => (a.key < b.key ? 1 : -1))
    const friends = yield* Effect.forEach(rows, (row) =>
      Effect.map(readPersonBySlug(row.owner), (person) => ({
        person: { handle: row.owner, name: person.name },
        entry: row.entry,
      })),
    )
    return { film, friends, average: averageOf(rows) }
  })
