// "Nos Favoritos de" (#1174, map #1173): on a film's page, the Pessoas
// who have the film among their Favoritos (#660), the ones the viewer
// follows (Amigos) and everyone. The Favoritos are public with the Perfil:
// each Pessoa goes through the visibility rule, so a Pessoa without her own
// Conta, a closed Perfil, a Bloqueio and an Oculto keep her out, as with the
// Diário. It reads the derived tables (`favorites`, `follows`). Not
// Evidência: nothing of the Recomendação reads it.

import { Effect } from 'effect'
import type { DataStore } from '../data/DataStore.ts'
import { readPersonBySlug } from '../people/people.ts'
import type { Environment } from '../runtime/Environment.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'
import type { FeedPerson } from './feed.ts'
import { visibilityFor, type Viewer, type Visibility } from './visibility.ts'

/** The most Pessoas each list names. */
export const FAVORITED_BY_MAX = 50

export interface FavoritedByInput {
  /** The film's Catalog id (tt...). */
  readonly film: string
  /** Quem olha; `null` follows no one. */
  readonly viewer: Viewer
}

/** Nos Favoritos de [favorited by]. */
export interface FavoritedBy {
  readonly film: string
  /** How many Pessoas the viewer may see with the film among theirs. */
  readonly total: number
  /** The ones the viewer follows, by name; up to `FAVORITED_BY_MAX`. */
  readonly friends: readonly FeedPerson[]
  /** All of them, the ones she follows first, then by name; up to
   * `FAVORITED_BY_MAX`. */
  readonly everyone: readonly FeedPerson[]
}

/** The Pessoas with the film among their Favoritos whose Perfil the rule
 * lets through, the followed ones first, then by slug. */
const visiblePeople = (
  db: Connection,
  rule: Visibility,
  viewer: Viewer,
  film: string,
) =>
  Effect.map(
    db.all(
      `SELECT v.person,
              EXISTS (SELECT 1 FROM follows f
                       WHERE f.follower = ? AND f.followed = v.person)
                AS followed
         FROM favorites v
        WHERE v.film = ?
        ORDER BY followed DESC, v.person`,
      viewer,
      film,
    ),
    (rows) =>
      rows
        .map((row) => ({
          handle: String(row['person']),
          followed: row['followed'] === 1,
        }))
        .filter((person) => rule.canSeeProfile(person.handle)),
  )

/** Who has `film` among the Favoritos, as `viewer` may see. */
export const favoritedBy = (
  input: FavoritedByInput,
): Effect.Effect<
  FavoritedBy,
  EngineError | SqliteError,
  DataStore | Environment | Sqlite
> =>
  Effect.gen(function* () {
    const { film, viewer } = input
    const rule = yield* visibilityFor(viewer)
    const sqlite = yield* Sqlite
    const all = yield* sqlite.read((db) =>
      visiblePeople(db, rule, viewer, film),
    )
    const named = (people: typeof all) =>
      Effect.map(
        Effect.forEach(people, (p) =>
          Effect.map(readPersonBySlug(p.handle), (person) => ({
            handle: p.handle,
            name: person.name,
          })),
        ),
        (list) =>
          list.toSorted(
            (a, b) =>
              a.name.localeCompare(b.name, 'pt-BR') ||
              a.handle.localeCompare(b.handle),
          ),
      )
    const friends = yield* named(
      all.filter((p) => p.followed).slice(0, FAVORITED_BY_MAX),
    )
    const others = yield* named(
      all
        .filter((p) => !p.followed)
        .slice(0, FAVORITED_BY_MAX - friends.length),
    )
    return {
      film,
      total: all.length,
      friends,
      everyone: [...friends, ...others],
    }
  })
