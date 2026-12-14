import { mkdirSync, statSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Context, Effect, Layer } from 'effect'
import { Environment, type EngineError } from '../runtime/EngineError.ts'
import { SqliteError, Sqlite, type Connection } from '../sqlite/Sqlite.ts'
import { createHash } from 'node:crypto'
import { pyRound } from '../compat/text.ts'
import { resolvePerson } from '../people/people.ts'
import { readRatingScale } from '../people/facts.ts'
import {
  sampleRatedTitles,
  predictionConfidence,
  type Candidate,
  type PredictionConfidence,
} from '../recommendation/candidates.ts'
import { resolvePanel } from '../recommendation/programs.ts'
import type { Round } from '../recommendation/preferences.ts'
import { predictRatings } from '../recommendation/similarity.ts'
import { Run } from '../runtime/Run.ts'

// The Notas previstas kept per Pessoa (#1703), in the cache database (`FILMES_CACHE`, beside the on-demand sources'
// answers): not rebuilt, not user data, and shared by the app and its admin worker, which computes them. One set
// per Pessoa, keyed by the Catálogo it was computed on and a hash of her Notas, so a reader knows a stale set; a
// new run replaces the whole set in one transaction, and until it ends the old one stays.
//
// Its own connection to the file, in WAL mode with a busy timeout, as `SourceCache`'s: the worker writes while the
// app reads.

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
interface PredictionKey {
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
>('@filmes/engine/catalog/PredictionJobs', {
  defaultValue: () => null,
})

// A Pessoa's Notas previstas on every title of the Catálogo, computed all at once and stored (#1703,
// `PredictionStore`): the Galeria's Nota prevista order ranks the whole set, and the Lançamentos and the Aposta
// shelf read it when it is fresh. A set is fresh while the Catálogo's file, the config's weights and her Notas are
// the ones it was computed on. Each prediction is the Recomendação's (taste neighbours and the Calibração), with
// its confidence and safe score (#1702), as `predicted.ts` gives it.

const sha = (text: string): string =>
  createHash('sha256').update(text).digest('hex').slice(0, 32)

/** What tells this Catálogo's file from the one `db:publish` swaps in. */
const fileIdentity = (path: string): string => {
  const stat = statSync(path, { throwIfNoEntry: false, bigint: true })
  return stat === undefined
    ? path
    : `${stat.dev}:${stat.ino}:${stat.birthtimeNs}`
}

/** What her set is computed on now: the Catálogo's file with the weights,
 * and every Nota of hers (a film she rated is no prediction). */
const keyNow = (db: Connection, person: string) =>
  Effect.gen(function* () {
    const environment = yield* Environment
    const database = yield* environment.path('database')
    const ratings = yield* db.all(
      `SELECT fato_id, filme_id, nota, data, tipo, par_a_par FROM notas
       WHERE pessoa = ? ORDER BY fato_id`,
      person,
    )
    const key: PredictionKey = {
      catalog: sha(
        JSON.stringify([fileIdentity(database), environment.weights]),
      ),
      ratings: sha(JSON.stringify(ratings)),
    }
    return key
  })

const isFresh = (set: StoredSet | undefined, key: PredictionKey) =>
  set !== undefined &&
  set.catalog === key.catalog &&
  set.ratings === key.ratings

/** Her Nota prevista on every title a taste neighbour rated. */
const predictAll = (db: Connection, person: string) =>
  Effect.gen(function* () {
    const { weights } = yield* Environment
    const run = yield* Run
    const round: Round = {
      db,
      weights,
      today: run.today,
      candidates: yield* sampleRatedTitles(db),
      attendees: [person],
      moods: [],
      panel: (yield* resolvePanel(undefined)).values,
      tags: [],
      scales: new Map([[person, yield* readRatingScale(db, person, weights)]]),
    }
    const films = new Map<string, StoredPrediction>()
    for (const [id, p] of yield* predictRatings(round, person)) {
      const value = pyRound(p.value, 2)
      films.set(id, {
        value,
        raters: p.raters,
        deviation: p.deviation,
        ...predictionConfidence(
          {
            value,
            raters: p.raters,
            deviation: p.deviation,
            residual: p.residual,
          },
          weights.prediction_confidence,
        ),
      })
    }
    return films
  })

/** Computes her set and stores it, under the key read before it started:
 * a Nota given meanwhile leaves the set stale. */
const computeAndStore = (person: string) =>
  Effect.gen(function* () {
    const sqlite = yield* Sqlite
    const { key, films } = yield* sqlite.read((db) =>
      Effect.gen(function* () {
        const key = yield* keyNow(db, person)
        return { key, films: yield* predictAll(db, person) }
      }),
    )
    const store = yield* PredictionStore
    yield* store.write(person, key, (yield* Run).today, films)
    return (yield* store.read(person))!
  })

export interface ComputePredictionsRequest {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
}

export interface ComputedPredictions {
  readonly person: string
  /** How many titles have a Nota prevista for her. */
  readonly films: number
}

/** Computes the Pessoa's Notas previstas on every title and stores them
 * (#1703): what the admin worker runs. Fails `unknown_person` on a name of
 * no one. */
export const computePredictions = (request: ComputePredictionsRequest) =>
  Effect.gen(function* () {
    const { slug } = yield* resolvePerson(request.person)
    const set = yield* computeAndStore(slug)
    const computed: ComputedPredictions = {
      person: slug,
      films: set.films.size,
    }
    return computed
  })

/** Hands her a new run: to the admin worker, or in the call with none. */
const runFor = (person: string) =>
  Effect.gen(function* () {
    const jobs = yield* PredictionJobs
    if (jobs === null) return yield* computeAndStore(person)
    jobs(person)
    return undefined
  })

/** Her stored set for the Galeria's order: the fresh one; else the stale
 * one, while a new run is asked for; undefined before the first run ends.
 * With no one to hand the run to, it is computed now. */
export const storedPredictions = (person: string) =>
  Effect.gen(function* () {
    const key = yield* (yield* Sqlite).read((db) => keyNow(db, person))
    const set = yield* (yield* PredictionStore).read(person)
    if (isFresh(set, key)) return set
    return (yield* runFor(person)) ?? set
  })

/** Her stored set only when it is fresh, for the Lançamentos and the
 * Aposta shelf, which compute as before without it. A stale set asks for
 * a new run (a Nota came after it); a missing one does not: the run
 * begins the first time she sorts the Galeria by her Nota prevista. */
export const freshPredictions = (person: string) =>
  Effect.gen(function* () {
    const key = yield* (yield* Sqlite).read((db) => keyNow(db, person))
    const set = yield* (yield* PredictionStore).read(person)
    if (set === undefined) return undefined
    if (isFresh(set, key)) return set
    const jobs = yield* PredictionJobs
    if (jobs !== null) jobs(person)
    return undefined
  })

// Item-item neighbourhood from the MovieLens ratings of 4 or more (`catalogo/vizinhos.py` `calcular`). It is the
// one rule: the Catalog (`vizinhos`) and the offline evaluation (`avaliar`) call it, so the evaluation measures the
// neighbourhood that goes to production.
//
// Python builds a scipy CSR matrix and multiplies a batch of rows by its transpose; here the same counts come from
// typed arrays: for a film, each user who gave it 4+ adds one to every other film she gave 4+. The counts are
// integers, so the result is exact; ties break by column, as Python's `argpartition` on `column − count × films`
// does (risk R15 of #76).

/** Neighbours kept per film. */
export const TOP_K = 50
/** Rows per progress step (Python's `LOTE`). */
export const BATCH = 128

/** `(film, neighbour, base, both)`: `base` is how many distinct users gave
 * the film 4+, `both` how many gave 4+ to both. */
export type NeighborPair = readonly [string, string, number, number]

export interface NeighborOptions {
  /** Only these rows (indexes into `films`). */
  readonly seeds?: Iterable<number>
  /** Called before each batch with (rows done, rows in all). */
  readonly onBatch?: (done: number, total: number) => void
}

/** Rows of a CSR built from (row, column) pairs, each column once per row,
 * columns ascending. */
const csr = (
  rows: number,
  rowOf: Int32Array,
  columnOf: Int32Array,
): { readonly start: Int32Array; readonly columns: Int32Array } => {
  const counts = new Int32Array(rows + 1)
  for (const row of rowOf) counts[row + 1]! += 1
  for (let i = 0; i < rows; i++) counts[i + 1]! += counts[i]!
  const fill = counts.slice(0, rows)
  const columns = new Int32Array(rowOf.length)
  for (let i = 0; i < rowOf.length; i++)
    columns[fill[rowOf[i]!]!++] = columnOf[i]!
  // Sort each row and drop repeats (scipy sums them, then `data.fill(1)`).
  const start = new Int32Array(rows + 1)
  let out = 0
  for (let row = 0; row < rows; row++) {
    start[row] = out
    const slice = columns.subarray(counts[row]!, counts[row + 1]!).sort()
    for (let i = 0; i < slice.length; i++)
      if (i === 0 || slice[i] !== slice[i - 1]) columns[out++] = slice[i]!
  }
  start[rows] = out
  return { start, columns: columns.slice(0, out) }
}

/** The `TOP_K` neighbours of each film (or of each seed row), as
 * `(film, neighbour, base, both)`, neighbours in id order.
 *
 * `items[i]` and `users[i]` are one 4+ vote: the film's index in `films`
 * and the user. */
export function* computeNeighbors(
  films: readonly string[],
  items: Int32Array,
  users: Int32Array,
  options: NeighborOptions = {},
): Generator<NeighborPair> {
  if (users.length === 0) return
  let userCount = 0
  for (const user of users) if (user + 1 > userCount) userCount = user + 1
  const byFilm = csr(films.length, items, users)
  const byUser = csr(userCount, users, items)
  const rows =
    options.seeds === undefined
      ? films.map((_, i) => i)
      : [...new Set(options.seeds)].sort((a, b) => a - b)
  const counts = new Int32Array(films.length)
  const touched: number[] = []
  for (let first = 0; first < rows.length; first += BATCH) {
    options.onBatch?.(first, rows.length)
    for (const item of rows.slice(first, first + BATCH)) {
      for (let u = byFilm.start[item]!; u < byFilm.start[item + 1]!; u++) {
        const user = byFilm.columns[u]!
        for (let j = byUser.start[user]!; j < byUser.start[user + 1]!; j++) {
          const other = byUser.columns[j]!
          if (counts[other] === 0) touched.push(other)
          counts[other]! += 1
        }
      }
      const others = touched.filter((other) => other !== item)
      others.sort((a, b) => counts[b]! - counts[a]! || a - b)
      const chosen = others.slice(0, TOP_K).sort((a, b) => a - b)
      const base = byFilm.start[item + 1]! - byFilm.start[item]!
      for (const other of chosen)
        yield [films[item]!, films[other]!, base, counts[other]!]
      for (const other of touched) counts[other] = 0
      touched.length = 0
    }
  }
}

// A Pessoa's Nota prevista on some films of the Catálogo, as the Recomendação gives it (taste neighbours and the
// Calibração), for the pages that show it outside a Sessão: the Lançamentos (#640) when her stored set (#1703) is
// not fresh, with its confidence and safe score (#1702). No Evidence, no Fato.

/** A Nota prevista outside a Sessão: the prediction, 1 to 10 with two
 * decimals, how sure it is and its safe score (`prediction-confidence.ts`). */
export interface Predicted extends PredictionConfidence {
  readonly value: number
}

/** The viewer's Nota prevista on each of `films`, by tconst; a film with
 * none is absent. */
export const predictedFor = (
  db: Connection,
  viewer: string,
  films: ReadonlyArray<Candidate>,
) =>
  Effect.gen(function* () {
    const { weights } = yield* Environment
    const run = yield* Run
    const round: Round = {
      db,
      weights,
      today: run.today,
      candidates: new Map(films.map((film) => [film.id, film])),
      attendees: [viewer],
      moods: [],
      panel: (yield* resolvePanel(undefined)).values,
      tags: [],
      scales: new Map([[viewer, yield* readRatingScale(db, viewer, weights)]]),
    }
    const predictions = yield* predictRatings(round, viewer)
    return new Map(
      [...predictions].map(([id, p]) => {
        const value = pyRound(p.value, 2)
        const predicted: Predicted = {
          value,
          ...predictionConfidence(
            {
              value,
              raters: p.raters,
              deviation: p.deviation,
              residual: p.residual,
            },
            weights.prediction_confidence,
          ),
        }
        return [id, predicted] as const
      }),
    )
  })
