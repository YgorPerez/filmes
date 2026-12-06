// The database's copy of the Diário (#592): every entry in `diary_entries`,
// for the Feed and "Amigos que viram", and its Fato, a Já visto of the
// author with the Fonte "diário" (a row of `notas` when it has a Nota, of
// `ja_visto` when not), dated the day she watched it or, when she does not
// remember, the day she wrote it. The Fato's id is the entry's, so editing
// the Nota keeps it. A rebuild loads them all (the loading step), the
// start-up reload too, and a write syncs its one entry in the same
// transaction.

import { Effect } from 'effect'
import { factId } from '../compat/fact-id.ts'
import type { DataStore } from '../data/DataStore.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import type { Environment } from '../runtime/Environment.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'
import { readDiaryEntries, type DiaryEntry } from './diary-file.ts'

/** The Fonte of a Diário Fato. */
const DIARY_SOURCE = 'diário'

/** The entry's Fato id. */
export const diaryFactId = (entry: DiaryEntry): string =>
  factId('diario', entry.author, entry.id)

/** The entry's rows. */
const insertEntry = (db: Connection, entry: DiaryEntry) =>
  Effect.gen(function* () {
    const fact = diaryFactId(entry)
    yield* db.run(
      `INSERT INTO diary_entries (id, person, film_id, watched, rating, rewatched, writeup, spoiler, visibility, created, edited, fato_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      entry.id,
      entry.author,
      entry.film,
      entry.watched,
      entry.rating,
      entry.rewatched ? 1 : 0,
      entry.writeup,
      entry.spoiler ? 1 : 0,
      entry.visibility,
      entry.created,
      entry.edited ?? null,
      fact,
    )
    const date = entry.watched ?? entry.created
    if (entry.rating === null)
      yield* db.run(
        "INSERT INTO ja_visto (fato_id, pessoa, filme_id, tipo, data, fonte) VALUES (?, ?, ?, 'declarado', ?, ?)",
        fact,
        entry.author,
        entry.film,
        date,
        DIARY_SOURCE,
      )
    else
      yield* db.run(
        "INSERT INTO notas (fato_id, pessoa, filme_id, nota, data, fonte, tipo) VALUES (?, ?, ?, ?, ?, ?, 'nota')",
        fact,
        entry.author,
        entry.film,
        entry.rating / 2,
        date,
        DIARY_SOURCE,
      )
  })

/** Deletes the entry's rows, or every entry's. */
const deleteRows = (db: Connection, entry: DiaryEntry | null) =>
  Effect.gen(function* () {
    if (entry === null) {
      yield* db.run('DELETE FROM diary_entries')
      yield* db.run("DELETE FROM notas WHERE fato_id LIKE 'diario:%'")
      yield* db.run("DELETE FROM ja_visto WHERE fato_id LIKE 'diario:%'")
      return
    }
    const fact = diaryFactId(entry)
    yield* db.run('DELETE FROM diary_entries WHERE id = ?', entry.id)
    yield* db.run('DELETE FROM notas WHERE fato_id = ?', fact)
    yield* db.run('DELETE FROM ja_visto WHERE fato_id = ?', fact)
  })

/** Replaces the entry's rows: with its new state, or none when removed. */
export const syncDiaryEntry = (
  db: Connection,
  entry: DiaryEntry,
  removed = false,
): Effect.Effect<void, SqliteError> =>
  Effect.gen(function* () {
    yield* deleteRows(db, entry)
    if (!removed) yield* insertEntry(db, entry)
  })

/** Loads every entry (the rebuild's step). */
export const loadDiary = (
  db: Connection,
): Effect.Effect<void, EngineError | SqliteError, DataStore | Environment> =>
  Effect.gen(function* () {
    yield* deleteRows(db, null)
    for (const entry of yield* readDiaryEntries()) yield* insertEntry(db, entry)
  })

/** Reloads every entry's rows from the store, at start-up. */
export const reloadDiary: Effect.Effect<
  void,
  EngineError | SqliteError,
  Environment | Sqlite | DataStore
> = Effect.flatMap(Sqlite, (sqlite) => sqlite.write(loadDiary))
