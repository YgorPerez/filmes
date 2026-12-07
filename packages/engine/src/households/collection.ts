// Coleção da Casa [collection] (#656): the films a Casa owns, each on disc
// (`disc`: DVD, Blu-ray) or as a file (`file`), in filmes-dados as
// `household-collections/<slug>.json`, a list of `{ film, format }` in the
// order they came in. Any Dono member reads and edits it; to anyone else the
// Casa does not exist (`unknown_household`). Só o que temos passes a film in
// the Coleção even with no offer in Brazil (`only_ours`, the line "na coleção
// da Casa"); it is no Fato and adds no utility.

import { Effect } from 'effect'
import { DataStore } from '../data/DataStore.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import type { Run } from '../runtime/Run.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'
import type { GitError } from '../data/git.ts'
import {
  collectionFile,
  COLLECTION_FORMATS,
  readCollection,
  type CollectionFormat,
  type StoredCollection,
} from './collection-file.ts'
import { change, readHousehold } from './households.ts'
import { displayTitleSql } from '../catalog/title.ts'

/** A film of the Coleção as the Casa page shows it. */
export interface CollectionFilmJson {
  readonly film: string
  readonly title: string
  readonly year: number | null
  readonly format: CollectionFormat
}

export interface CollectionJson {
  readonly household: string
  /** In the order they came in; one that left the Catálogo is not shown. */
  readonly films: ReadonlyArray<CollectionFilmJson>
}

/** The films with their title and year; one the Catálogo lacks is left
 * out. */
const collectionJson = (
  db: Connection,
  household: string,
  stored: StoredCollection,
): Effect.Effect<CollectionJson, SqliteError> =>
  Effect.map(
    Effect.forEach(stored, ({ film, format }) =>
      Effect.map(
        db.get(
          `SELECT ${displayTitleSql('filmes')} AS titulo, ano FROM filmes WHERE id = ?`,
          film,
        ),
        (row): CollectionFilmJson | null =>
          row === undefined
            ? null
            : {
                film,
                title: String(row.titulo),
                year: row.ano === null ? null : Number(row.ano),
                format,
              },
      ),
    ),
    (films) => ({
      household,
      films: films.filter((f): f is CollectionFilmJson => f !== null),
    }),
  )

/** The Coleção of a Casa the Dono is in. */
export const householdCollection = (input: {
  readonly household: string
}): Effect.Effect<
  CollectionJson,
  EngineError | SqliteError,
  DataStore | Sqlite | Run
> =>
  Effect.gen(function* () {
    const { household } = yield* readHousehold(input)
    const stored = yield* readCollection(household)
    return yield* (yield* Sqlite).read((db) =>
      collectionJson(db, household, stored),
    )
  })

const refused = (message: string) =>
  Effect.fail(engineError('invalid_usage', message))

/** Writes the Coleção, or takes the file out when it is empty. */
const writeCollection = (slug: string, films: StoredCollection) =>
  Effect.flatMap(DataStore, (store) =>
    films.length === 0
      ? store.remove(collectionFile(slug))
      : store.write(
          collectionFile(slug),
          `${JSON.stringify(films, null, 2)}\n`,
        ),
  )

/** One commit that changes the Coleção of a Casa the Dono is in, and
 * returns it. */
const changeCollection = (
  household: string,
  message: string,
  edit: (
    films: StoredCollection,
    db: Connection,
  ) => Effect.Effect<StoredCollection, EngineError | SqliteError>,
): Effect.Effect<
  CollectionJson,
  EngineError | SqliteError | GitError,
  DataStore | Run
> =>
  change(household, message, (h, _, db) =>
    Effect.gen(function* () {
      if (db === null)
        return yield* engineError(
          'missing_database',
          'a Coleção precisa do banco para achar os filmes',
        )
      const films = yield* edit(yield* readCollection(h.slug), db)
      yield* writeCollection(h.slug, films)
      return yield* collectionJson(db, h.slug, films)
    }),
  )

export interface AddToCollectionInput {
  /** The Casa's slug. */
  readonly household: string
  /** A tconst of the Catálogo. */
  readonly film: string
  readonly format: CollectionFormat
}

/** Puts a film in the Coleção at the end, or changes the format of one it
 * has, in place. */
export const addToCollection = (input: AddToCollectionInput) =>
  Effect.gen(function* () {
    if (!/^tt\d+$/.test(input.film))
      return yield* refused(`'${input.film}' não é um filme (tt...)`)
    if (!COLLECTION_FORMATS.includes(input.format))
      return yield* refused(
        `formato '${String(input.format)}': disc (disco) ou file (arquivo)`,
      )
    return yield* changeCollection(
      input.household,
      `coleção +${input.film} de`,
      (films, db) =>
        Effect.gen(function* () {
          const row = yield* db.get(
            'SELECT 1 FROM filmes WHERE id = ?',
            input.film,
          )
          if (row === undefined)
            return yield* engineError(
              'unknown_target',
              `'${input.film}' não está no Catálogo`,
            )
          const entry = { film: input.film, format: input.format }
          return films.some((f) => f.film === input.film)
            ? films.map((f) => (f.film === input.film ? entry : f))
            : [...films, entry]
        }),
    )
  })

/** Takes a film out of the Coleção; one it does not have changes
 * nothing. */
export const removeFromCollection = (input: {
  readonly household: string
  readonly film: string
}) =>
  changeCollection(input.household, `coleção -${input.film} de`, (films) =>
    Effect.succeed(films.filter((f) => f.film !== input.film)),
  )
