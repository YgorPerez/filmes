// `pnpm data:import`, `pnpm data:export` (#477) and `pnpm data:nightly`
// (#483): filmes-dados into users.sqlite and back, by the engine's
// `importData` and `exportData`, and the nightly backup and export run once
// by hand (`nightlyBackup`). From the repository root:
//
//   pnpm data:import <filmes-dados> <users.sqlite>
//   pnpm data:export <users.sqlite> <folder>
//   FILMES_USERS_DB=… FILMES_DADOS=… FILMES_BACKUPS=… pnpm data:nightly
//   FILMES_PLAYBACK_STAGES=… pnpm data:playback [<from> [<to>]]
//   FILMES_SPEED_DB=… pnpm data:starts
//   FILMES_USERS_DB=… pnpm data:social profiles|follows|keepers <slug> [--apply]
//
// `social` is the one-off of map #1151 (#1152, the engine's
// `social/everyone.ts`): every Perfil public, everyone follows everyone,
// and one Conta (named by its own Pessoa's slug) stops keeping whom it does
// not watch with. Without `--apply` it only counts. It writes users.sqlite
// alone: the app's `follows` table catches up on its next start-up reload.
//
// `playback` prints how long each stage of the plays took (#3236), as medians,
// between two UTC days, both included. It opens no user data.
//
// `starts` prints what the last 100 conclusive playback starts of each mode
// say of the goal of 95 (#4329): counts and medians, and no user data either.
//
// The import takes a clean work tree into an empty users.sqlite; the export
// writes the tree, removes what the store no longer has and leaves `.git`
// alone. The nightly reads its paths, and the push's remote and key, from
// the environment, as the app does. The outcome's JSON (counts, the HEAD
// and the commit, never content) goes to stdout. The config is the repo's
// `config/` unless `FILMES_CONFIG` says otherwise; no derived database is
// opened, and `FILMES_MAINTENANCE` does not apply: these are the cutover's
// own steps.
//
// `pnpm build` also bundles this file, with the engine, into
// `.output/ops/data-store.mjs` (`vite.ops.config.ts`), which the image
// carries: the cutover runs it in the live image on the VPS
// (`deploy-plan.ts`).
//
// Runs on plain `node`, which reads TypeScript by itself.

import { existsSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import {
  EngineError,
  copyAndMigrateDatabase,
  everyoneFollows,
  exportData,
  importData,
  inspectDatabaseSchema,
  makeEngine,
  nightlyBackup,
  openEveryProfile,
  playbackStarts,
  trimKeepers,
  votingReport,
  type Engine,
  type SchemaMigration,
} from '@filmes/engine'
import { lastStarts } from '../server/last-starts.ts'
import { playbackStages } from '../server/playback-stages.ts'
import { REPO } from './db-build.ts'

const USAGE = [
  'Usage: pnpm data:import <filmes-dados> <users.sqlite>',
  '       FILMES_USERS_DB=… pnpm data:voting',
  '       FILMES_PLAYBACK_STAGES=… pnpm data:playback [<from> [<to>]]  (YYYY-MM-DD)',
  '       FILMES_SPEED_DB=… pnpm data:starts',
  '       pnpm data:export <users.sqlite> <folder>',
  '       FILMES_USERS_DB=… FILMES_DADOS=… FILMES_BACKUPS=… pnpm data:nightly',
  '       FILMES_USERS_DB=… pnpm data:social profiles|follows|keepers <slug> [--apply]',
  '       node frontend/scripts/data-store.ts migrate-check <source.sqlite>',
  '       node frontend/scripts/data-store.ts migrate <source.sqlite> <destination.sqlite>',
].join('\n')

/** The nightly's outcome without what could name a Pessoa: the copy's file
 * name, how many copies went, the export's counts, the commit and the
 * push queue's numbers. */
const nightlySummary = (engine: Engine) =>
  engine.run(nightlyBackup).then((outcome) =>
    outcome.exitCode !== 0
      ? outcome
      : {
          ...outcome,
          output: {
            date: outcome.output.date,
            backup: basename(outcome.output.backup),
            removed: outcome.output.removed.length,
            export: outcome.output.export,
            changes: outcome.output.changes,
            commit: outcome.output.commit,
            pending: outcome.output.push.pending,
            failures: outcome.output.push.failures,
          },
        },
  )

/** A part of the one-off (#1152), from what follows `social`: its counts,
 * and the change only with `--apply`. */
const socialPart = (args: readonly string[]) => {
  const apply = args.includes('--apply')
  const [part, account, ...rest] = args.filter((arg) => arg !== '--apply')
  if (part === 'keepers')
    return account === undefined || rest.length > 0
      ? null
      : (engine: Engine) => engine.run(trimKeepers({ account, apply }))
  if (account !== undefined) return null
  if (part === 'profiles')
    return (engine: Engine) => engine.run(openEveryProfile({ apply }))
  if (part === 'follows')
    return (engine: Engine) => engine.run(everyoneFollows({ apply }))
  return null
}

/** The outcome as it is printed: a refusal is its code alone, since a
 * message may name a document, and so a Pessoa. */
const printable = (outcome: { exitCode: number; output: unknown }) =>
  outcome.exitCode === 0
    ? outcome.output
    : {
        error: {
          code: (outcome.output as { error: { code: string } }).error.code,
        },
      }

/** The operation and its users.sqlite, from the command line. */
const parse = (
  argv: readonly string[],
  env: Record<string, string | undefined>,
) => {
  const [command, first, second, ...rest] = argv
  if (command === 'voting' && first === undefined && env.FILMES_USERS_DB)
    return {
      usersDb: env.FILMES_USERS_DB,
      run: (engine: Engine) => engine.run(votingReport),
      countsOnly: true,
    }
  if (command === 'nightly' && first === undefined && env.FILMES_USERS_DB)
    return { usersDb: env.FILMES_USERS_DB, run: nightlySummary }
  if (command === 'social') {
    const run = socialPart(argv.slice(1))
    return run === null || !env.FILMES_USERS_DB
      ? null
      : { usersDb: env.FILMES_USERS_DB, run, countsOnly: true }
  }
  if (first === undefined || second === undefined || rest.length > 0)
    return null
  if (command === 'import')
    return {
      usersDb: second,
      run: (engine: Engine) => engine.run(importData(resolve(first))),
    }
  if (command === 'export')
    return {
      usersDb: first,
      run: (engine: Engine) => engine.run(exportData(resolve(second))),
    }
  return null
}

interface DataStoreArgs {
  /** `import <filmes-dados> <users.sqlite>`, `export <users.sqlite>
   * <folder>`, `nightly`, `social <part> [<slug>] [--apply]`,
   * `playback [<from> [<to>]]`, `starts`,
   * `migrate-check <source.sqlite>`, or `migrate <source.sqlite>
   * <destination.sqlite>`. */
  argv: readonly string[]
  env: Record<string, string | undefined>
  /** Where the outcome's JSON goes. */
  print: (text: string) => void
  /** Overrides target version and migrations for offline tests. */
  migrationOptions?: {
    readonly target?: number
    readonly migrations?: ReadonlyArray<SchemaMigration>
  }
}

async function runMigration({ argv, print, migrationOptions }: DataStoreArgs) {
  const [command, first, second] = argv
  const expected = command === 'migrate-check' ? 2 : 3
  if (!first || argv.length !== expected) {
    print(USAGE)
    return 2
  }
  const source = resolve(first)
  try {
    const result =
      second === undefined
        ? inspectDatabaseSchema(source, migrationOptions)
        : await copyAndMigrateDatabase({
            source,
            destination: resolve(second),
            ...migrationOptions,
          })
    print(JSON.stringify(result))
    return 0
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    const code = error instanceof EngineError ? error.code : 'internal'
    print(JSON.stringify({ error: { code, message } }))
    return 1
  }
}

/** The medians of the plays' stages (#3236). */
function playbackTimes({ argv, env, print }: DataStoreArgs) {
  const [, from, to, ...rest] = argv
  const path = env.FILMES_PLAYBACK_STAGES
  const days = [from, to].every(
    (day) => day === undefined || /^\d{4}-\d{2}-\d{2}$/.test(day),
  )
  if (!path || !days || rest.length > 0) {
    print(USAGE)
    return 2
  }
  if (!existsSync(path)) {
    print(JSON.stringify({ error: { code: 'missing_database' } }))
    return 1
  }
  const stages = playbackStages(path)
  try {
    print(JSON.stringify(stages.report(from, to)))
    return 0
  } finally {
    stages.close()
  }
}

/** The last starts of each playback mode (#4329). */
async function startsReport({ argv, env, print }: DataStoreArgs) {
  const path = env.FILMES_SPEED_DB && resolve(env.FILMES_SPEED_DB)
  if (!path || argv.length > 1) {
    print(USAGE)
    return 2
  }
  if (!existsSync(path)) {
    print(JSON.stringify({ error: { code: 'missing_database' } }))
    return 1
  }
  const engine = makeEngine({
    FILMES_CONFIG: join(REPO, 'config'),
    ...env,
    FILMES_SPEED_DB: path,
    // As below, nothing else is opened.
    FILMES_BANCO: `${path}.no-database`,
    FILMES_MAINTENANCE: undefined,
  })
  try {
    const kept = await engine.run(playbackStarts)
    print(
      JSON.stringify(
        kept.exitCode === 0 ? lastStarts(kept.output) : printable(kept),
      ),
    )
    return kept.exitCode
  } finally {
    await engine.dispose()
  }
}

/** Runs `data:<command>`; returns the exit code. */
export async function runDataStore(args: DataStoreArgs): Promise<number> {
  const { argv, env, print } = args
  if (argv[0] === 'migrate-check' || argv[0] === 'migrate')
    return runMigration(args)
  if (argv[0] === 'playback') return playbackTimes(args)
  if (argv[0] === 'starts') return startsReport(args)

  const parsed = parse(argv, env)
  if (parsed === null) {
    print(USAGE)
    return 2
  }
  const usersDb = resolve(parsed.usersDb)
  const engine = makeEngine({
    FILMES_CONFIG: join(REPO, 'config'),
    ...env,
    FILMES_DATA_STORE: 'sqlite',
    FILMES_USERS_DB: usersDb,
    // A derived database that is never there: the transaction writes only
    // users.sqlite, whatever database the machine has.
    FILMES_BANCO: `${usersDb}.no-database`,
    FILMES_MAINTENANCE: undefined,
  })
  try {
    const outcome = await parsed.run(engine)
    print(
      JSON.stringify(
        'countsOnly' in parsed ? printable(outcome) : outcome.output,
      ),
    )
    return outcome.exitCode
  } finally {
    await engine.dispose()
  }
}

if (import.meta.main)
  process.exitCode = await runDataStore({
    argv: process.argv.slice(2),
    env: process.env,
    print: (text) => process.stdout.write(`${text}\n`),
  })
