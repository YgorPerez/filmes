// The Listas in the derived database (`film_lists`, `film_list_items`, #595)
// for the Feed (#598): a rebuild loads them all (the step `70_film_lists`),
// the start-up reload too, and each write of a Lista syncs that one in the
// same transaction.

import { Effect } from 'effect'
import type { DataStore } from '../data/DataStore.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import type { Environment } from '../runtime/Environment.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'
import { readFilmLists, type FilmList } from './FilmList.ts'

const clear = (db: Connection, id: string) =>
  Effect.all([
    db.run('DELETE FROM film_lists WHERE id = ?', id),
    db.run('DELETE FROM film_list_items WHERE list = ?', id),
  ])

const insert = (db: Connection, list: FilmList) =>
  Effect.gen(function* () {
    yield* db.run(
      `INSERT INTO film_lists (id, owner, title, description, ranked,
         visibility, created_on, edited_on, cloned_from)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      list.id,
      list.owner,
      list.title,
      list.description,
      list.ranked ? 1 : 0,
      list.visibility,
      list.createdOn,
      list.editedOn,
      list.clonedFrom,
    )
    yield* db.runMany(
      'INSERT INTO film_list_items (list, position, film, note) VALUES (?, ?, ?, ?)',
      list.items.map((i, n) => [list.id, n + 1, i.film, i.note]),
    )
  })

/** The Lista's rows as its document says; `null` takes them out. */
export const syncFilmList = (
  db: Connection,
  id: string,
  list: FilmList | null,
): Effect.Effect<void, SqliteError> =>
  Effect.gen(function* () {
    yield* clear(db, id)
    if (list !== null) yield* insert(db, list)
  })

/** Every Lista into `db`, over what was there. */
export const loadFilmLists = (
  db: Connection,
): Effect.Effect<void, EngineError | SqliteError, DataStore> =>
  Effect.gen(function* () {
    const lists = yield* readFilmLists()
    yield* db.exec('DELETE FROM film_lists; DELETE FROM film_list_items')
    yield* Effect.forEach(lists, (list) => insert(db, list), { discard: true })
  })

/** The reload's step: every Lista, in its own write. */
export const reloadFilmLists: Effect.Effect<
  void,
  EngineError | SqliteError,
  Environment | Sqlite | DataStore
> = Effect.flatMap(Sqlite, (sqlite) => sqlite.write(loadFilmLists))
