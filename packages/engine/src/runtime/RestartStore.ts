import { createHash } from 'node:crypto'
import { mkdirSync, statSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Context, Effect, Layer } from 'effect'
import { Environment, type SeedRankingWeights } from './EngineError.ts'

// What outlives a restart of the app (#1800) and a deploy that leaves the engine as it was, in the cache database (`FILMES_CACHE`, beside the on-demand sources'
// answers and the Notas previstas): not rebuilt, not swapped, not user data. Kept only when the engine
// knows what tells its code from another's (`FILMES_ENGINE_CODE`, a hash of the engine's source, config and
// dependencies, which the deploy's image sets), and under it, so a deploy never reads what other code computed; in a
// checkout nothing is kept, and everything behaves as before.
//
// - The seed rankings of the Grade de sementes (`measureSeedRanking`): a pure function of the Catálogo's file, three
//   tables of weights and the code it runs, measured in about a minute on the VPS. Kept under a hash of the three; the
//   warm-up drops the rest. The code is its own (`FILMES_RANKING_CODE`), so most deploys that change the engine still
//   find them.
// - The reload mark: the derived database already holds users.sqlite up to change `n` (`changes.id`). Written after
//   the reload's COMMIT and moved by each store transaction that committed both files, only from the value it had
//   before that transaction, so a write that reached users.sqlite alone (a crash between the COMMITs, a write outside
//   a transaction, another process) leaves it behind, and the next start reloads. It can lag, never lead. Its code is
//   the whole engine's: a fix in what writes those rows, by the reload or by any request, repairs the old ones only
//   if the next start reloads, and nearly every module can reach a write.
//
// A failure of this file never fails the app: a read gives nothing, a write is skipped, with a warning.

const SCHEMA = `
CREATE TABLE IF NOT EXISTS seed_rankings (
    catalog   TEXT NOT NULL,
    reference TEXT NOT NULL,
    ranking   TEXT NOT NULL,
    PRIMARY KEY (catalog, reference)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS reload_marks (
    database  TEXT PRIMARY KEY,
    users     TEXT NOT NULL,
    commit_id TEXT NOT NULL, -- the engine's code
    change_id INTEGER NOT NULL
);
`

/** How long a write waits for another process's lock. */
const BUSY_TIMEOUT_MS = 5000

/** What users.sqlite is at: its file and its last change. */
export interface StoreState {
  readonly users: string
  readonly changeId: number
}

export interface RestartStoreShape {
  /** The kept ranking of a seed, for this Catálogo, weights and code. */
  readonly ranking: (
    reference: string,
  ) => Effect.Effect<ReadonlyArray<string> | undefined>
  readonly keepRanking: (
    reference: string,
    ranking: ReadonlyArray<string>,
  ) => Effect.Effect<void>
  /** Drops the rankings of another Catálogo, weights or code. */
  readonly dropOtherRankings: Effect.Effect<void>
  /** Whether the derived database already holds users.sqlite as `state`. */
  readonly inSync: (state: StoreState) => Effect.Effect<boolean>
  /** After a reload that read users.sqlite at `state` or later. */
  readonly markReloaded: (state: StoreState) => Effect.Effect<void>
  /** After a transaction that committed users.sqlite from change `before`
   * to `after`, then the derived database. */
  readonly advance: (
    users: string,
    before: number,
    after: number,
  ) => Effect.Effect<void>
}

/** Keeps nothing: a checkout, or a process with no cache file. */
const keepsNothing: RestartStoreShape = {
  ranking: () => Effect.undefined,
  keepRanking: () => Effect.void,
  dropOtherRankings: Effect.void,
  inSync: () => Effect.succeed(false),
  markReloaded: () => Effect.void,
  advance: () => Effect.void,
}

export const RestartStore = Context.Reference<RestartStoreShape>(
  '@filmes/engine/runtime/RestartStore',
  { defaultValue: () => keepsNothing },
)

/** What tells one file from another put at the same path: its device,
 * inode and birth time, with the path. */
export const fileIdentity = (path: string): string => {
  const stat = statSync(path, { throwIfNoEntry: false, bigint: true })
  return stat === undefined
    ? path
    : `${path}:${stat.dev}:${stat.ino}:${stat.birthtimeNs}`
}

const sha = (text: string): string =>
  createHash('sha256').update(text).digest('hex').slice(0, 32)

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

const make = Effect.gen(function* () {
  const environment = yield* Environment
  const { code, rankingCode, weights } = environment
  const { cache, database } = environment.paths
  if (code === undefined || cache === undefined || database === undefined)
    return keepsNothing
  let db: DatabaseSync | undefined
  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      db?.close()
      db = undefined
    }),
  )
  /** `use` on the file, or `fallback` with a warning when it fails. */
  const withFile = <A>(
    what: string,
    fallback: A,
    use: (opened: DatabaseSync) => A,
  ): Effect.Effect<A> =>
    Effect.suspend(() => {
      try {
        db ??= openFile(cache)
        return Effect.succeed(use(db))
      } catch (error) {
        return Effect.as(
          Effect.logWarning(
            `restart store: ${what}: ${error instanceof Error ? error.message : String(error)}`,
          ),
          fallback,
        )
      }
    })
  /** The Catálogo's file, the weights and the code, as the rankings' key.
   * The weights are the ones `measureSeedRanking` can read, by its type. */
  const catalog = () => {
    const read: SeedRankingWeights = {
      catalog: weights.catalog,
      similar: weights.similar,
      model_tags: weights.model_tags,
    }
    return sha(JSON.stringify([fileIdentity(database), read, rankingCode]))
  }
  return {
    ranking: (reference) =>
      withFile('ranking', undefined, (opened) => {
        const row = opened
          .prepare(
            'SELECT ranking FROM seed_rankings WHERE catalog = ? AND reference = ?',
          )
          .get(catalog(), reference)
        return row === undefined
          ? undefined
          : (JSON.parse(String(row['ranking'])) as string[])
      }),
    keepRanking: (reference, ranking) =>
      withFile('keep ranking', undefined, (opened) => {
        opened
          .prepare(
            'INSERT OR REPLACE INTO seed_rankings (catalog, reference, ranking) VALUES (?, ?, ?)',
          )
          .run(catalog(), reference, JSON.stringify(ranking))
      }),
    dropOtherRankings: withFile('drop rankings', undefined, (opened) => {
      opened
        .prepare('DELETE FROM seed_rankings WHERE catalog <> ?')
        .run(catalog())
    }),
    inSync: (state) =>
      withFile('read the reload mark', false, (opened) => {
        const row = opened
          .prepare(
            'SELECT users, commit_id, change_id FROM reload_marks WHERE database = ?',
          )
          .get(fileIdentity(database))
        return (
          row !== undefined &&
          String(row['users']) === state.users &&
          String(row['commit_id']) === code &&
          Number(row['change_id']) === state.changeId
        )
      }),
    markReloaded: (state) =>
      withFile('write the reload mark', undefined, (opened) => {
        const identity = fileIdentity(database)
        opened.exec('BEGIN IMMEDIATE')
        try {
          // One mark per derived file: the others belong to files the
          // deploy already swapped out.
          opened
            .prepare('DELETE FROM reload_marks WHERE database <> ?')
            .run(identity)
          opened
            .prepare(
              'INSERT OR REPLACE INTO reload_marks (database, users, commit_id, change_id) VALUES (?, ?, ?, ?)',
            )
            .run(identity, state.users, code, state.changeId)
          opened.exec('COMMIT')
        } catch (error) {
          opened.exec('ROLLBACK')
          throw error
        }
      }),
    advance: (users, before, after) =>
      before === after
        ? Effect.void
        : withFile('advance the reload mark', undefined, (opened) => {
            opened
              .prepare(
                'UPDATE reload_marks SET change_id = ? WHERE database = ? AND users = ? AND commit_id = ? AND change_id = ?',
              )
              .run(after, fileIdentity(database), users, code, before)
          }),
  } satisfies RestartStoreShape
})

/** The store of the process: keeps under `FILMES_ENGINE_CODE` in the cache
 * file, or nothing without it. */
export const restartStoreLayer: Layer.Layer<never, never, Environment> =
  Layer.effect(RestartStore, make)
