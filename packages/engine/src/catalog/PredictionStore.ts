// The Notas previstas kept per Pessoa (#1703), in the cache database
// (`FILMES_CACHE`, beside the on-demand sources' answers): not rebuilt, not
// user data, and shared by the app and its admin worker, which computes
// them. One set per Pessoa, keyed by the Catálogo it was computed on and a
// hash of her Notas, so a reader knows a stale set; a new run replaces the
// whole set in one transaction, and until it ends the old one stays.
//
// Its own connection to the file, in WAL mode with a busy timeout, as
// `SourceCache`'s: the worker writes while the app reads.

import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Context, Effect, Layer } from 'effect'
import { Environment } from '../runtime/Environment.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import { SqliteError } from '../sqlite/Sqlite.ts'

const SCHEMA = `
CREATE TABLE IF NOT EXISTS predicted_sets (
    person      TEXT PRIMARY KEY,
    catalog     TEXT NOT NULL,
    ratings     TEXT NOT NULL,
    generation  INTEGER NOT NULL,
    computed_on TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS predicted_films (
    person     TEXT NOT NULL,
    film       TEXT NOT NULL,
    value      REAL NOT NULL,
    raters     INTEGER NOT NULL,
    deviation  REAL NOT NULL,
    confidence REAL NOT NULL,
    safe       REAL NOT NULL,
    PRIMARY KEY (person, film)
) WITHOUT ROWID;
`

/** How long a write waits for another process's lock. */
const BUSY_TIMEOUT_MS = 5000

/** One film's Nota prevista as the set keeps it: the prediction (1 to 10,
 * two decimals), the taste neighbours behind it and their spread, how
 * sure it is and its safe score (`prediction-confidence.ts`). */
export interface StoredPrediction {
  readonly value: number
  readonly raters: number
  readonly deviation: number
  readonly confidence: number
  readonly safe: number
}

/** What a set was computed on. */
export interface PredictionKey {
  /** The Catálogo's file and the config's weights. */
  readonly catalog: string
  /** Her Notas. */
  readonly ratings: string
}

/** A Pessoa's stored set. */
export interface StoredSet extends PredictionKey {
  /** Goes up with each run that replaces the set. */
  readonly generation: number
  /** `YYYY-MM-DD`. */
  readonly computedOn: string
  /** By tconst; a film with no Nota prevista is absent. */
  readonly films: ReadonlyMap<string, StoredPrediction>
}

type StoreError = EngineError | SqliteError

const fail = (cause: unknown): SqliteError =>
  new SqliteError({
    message: cause instanceof Error ? cause.message : String(cause),
    cause,
  })

const openFile = (path: string): DatabaseSync => {
  mkdirSync(dirname(path), { recursive: true })
  const opened = new DatabaseSync(path, { timeout: BUSY_TIMEOUT_MS })
  try {
    opened.exec('PRAGMA journal_mode = WAL')
    opened.exec(SCHEMA)
  } catch (error) {
    opened.close()
    throw error
  }
  return opened
}

const readSet = (
  db: DatabaseSync,
  person: string,
  kept: Map<string, StoredSet>,
): StoredSet | undefined => {
  const head = db
    .prepare(
      'SELECT catalog, ratings, generation, computed_on FROM predicted_sets WHERE person = ?',
    )
    .get(person)
  if (head === undefined) {
    kept.delete(person)
    return undefined
  }
  const generation = Number(head['generation'])
  const known = kept.get(person)
  if (known?.generation === generation) return known
  const films = new Map<string, StoredPrediction>()
  for (const row of db
    .prepare(
      'SELECT film, value, raters, deviation, confidence, safe FROM predicted_films WHERE person = ?',
    )
    .all(person))
    films.set(String(row['film']), {
      value: Number(row['value']),
      raters: Number(row['raters']),
      deviation: Number(row['deviation']),
      confidence: Number(row['confidence']),
      safe: Number(row['safe']),
    })
  const set: StoredSet = {
    catalog: String(head['catalog']),
    ratings: String(head['ratings']),
    generation,
    computedOn: String(head['computed_on']),
    films,
  }
  kept.set(person, set)
  return set
}

const writeSet = (
  db: DatabaseSync,
  person: string,
  key: PredictionKey,
  computedOn: string,
  films: ReadonlyMap<string, StoredPrediction>,
): void => {
  db.exec('BEGIN IMMEDIATE')
  try {
    const before = db
      .prepare('SELECT generation FROM predicted_sets WHERE person = ?')
      .get(person)
    db.prepare('DELETE FROM predicted_films WHERE person = ?').run(person)
    const insert = db.prepare(
      'INSERT INTO predicted_films (person, film, value, raters, deviation, confidence, safe) VALUES (?, ?, ?, ?, ?, ?, ?)',
    )
    for (const [film, p] of films)
      insert.run(
        person,
        film,
        p.value,
        p.raters,
        p.deviation,
        p.confidence,
        p.safe,
      )
    db.prepare(
      'INSERT OR REPLACE INTO predicted_sets (person, catalog, ratings, generation, computed_on) VALUES (?, ?, ?, ?, ?)',
    ).run(
      person,
      key.catalog,
      key.ratings,
      Number(before?.['generation'] ?? 0) + 1,
      computedOn,
    )
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

const forgetSets = (db: DatabaseSync, people: readonly string[]): void => {
  db.exec('BEGIN IMMEDIATE')
  try {
    for (const person of people) {
      db.prepare('DELETE FROM predicted_films WHERE person = ?').run(person)
      db.prepare('DELETE FROM predicted_sets WHERE person = ?').run(person)
    }
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

export class PredictionStore extends Context.Service<
  PredictionStore,
  {
    /** Her stored set, or undefined before the first run ended. */
    readonly read: (
      person: string,
    ) => Effect.Effect<StoredSet | undefined, StoreError>
    /** Replaces her set with `films`, computed on `key`. */
    readonly write: (
      person: string,
      key: PredictionKey,
      computedOn: string,
      films: ReadonlyMap<string, StoredPrediction>,
    ) => Effect.Effect<void, StoreError>
    /** Drops their sets ("Excluir minha conta"). */
    readonly forget: (
      people: readonly string[],
    ) => Effect.Effect<void, StoreError>
  }
>()('@filmes/engine/catalog/PredictionStore') {
  static readonly layer: Layer.Layer<PredictionStore, never, Environment> =
    Layer.effect(
      PredictionStore,
      Effect.gen(function* () {
        const environment = yield* Environment
        let db: DatabaseSync | undefined
        // The last set read of each Pessoa: a page reads it again only
        // after a run replaced it.
        const kept = new Map<string, StoredSet>()
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            db?.close()
            db = undefined
          }),
        )
        const open: Effect.Effect<DatabaseSync, StoreError> = Effect.suspend(
          () =>
            db !== undefined
              ? Effect.succeed(db)
              : Effect.flatMap(environment.path('cache'), (path) =>
                  Effect.try({
                    try: () => (db = openFile(path)),
                    catch: fail,
                  }),
                ),
        )
        return PredictionStore.of({
          read: (person) =>
            Effect.flatMap(open, (opened) =>
              Effect.try({
                try: () => readSet(opened, person, kept),
                catch: fail,
              }),
            ),
          write: (person, key, computedOn, films) =>
            Effect.flatMap(open, (opened) =>
              Effect.try({
                try: () => writeSet(opened, person, key, computedOn, films),
                catch: fail,
              }),
            ),
          forget: (people) =>
            Effect.flatMap(open, (opened) =>
              Effect.try({
                try: () => {
                  forgetSets(opened, people)
                  for (const person of people) kept.delete(person)
                },
                catch: fail,
              }),
            ),
        })
      }),
    )
}

/** Who computes a Pessoa's set when a reader finds it missing or stale:
 * the app hands it to the admin worker (`makeAdminJobs`) and the reader
 * goes on; `null` (a script, the tests, the MCP over stdio) computes it in
 * the call. */
export const PredictionJobs = Context.Reference<
  ((person: string) => void) | null
>('@filmes/engine/catalog/PredictionJobs', { defaultValue: () => null })
