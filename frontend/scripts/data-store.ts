// `pnpm data:import`, `pnpm data:export` (#477) and `pnpm data:nightly`
// (#483): filmes-dados into users.sqlite and back, by the engine's
// `importData` and `exportData`, and the nightly backup and export run once
// by hand (`nightlyBackup`). From the repository root:
//
//   pnpm data:import <filmes-dados> <users.sqlite>
//   pnpm data:export <users.sqlite> <folder>
//   FILMES_USERS_DB=… FILMES_DADOS=… FILMES_BACKUPS=… pnpm data:nightly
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

import { basename, join, resolve } from 'node:path'
import {
  exportData,
  importData,
  makeEngine,
  nightlyBackup,
  type Engine,
} from '@filmes/engine'
import { REPO } from './db-build.ts'

const USAGE = [
  'Usage: pnpm data:import <filmes-dados> <users.sqlite>',
  '       pnpm data:export <users.sqlite> <folder>',
  '       FILMES_USERS_DB=… FILMES_DADOS=… FILMES_BACKUPS=… pnpm data:nightly',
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

/** The operation and its users.sqlite, from the command line. */
const parse = (
  argv: readonly string[],
  env: Record<string, string | undefined>,
) => {
  const [command, first, second, ...rest] = argv
  if (command === 'nightly' && first === undefined && env.FILMES_USERS_DB)
    return { usersDb: env.FILMES_USERS_DB, run: nightlySummary }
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

/** Runs `data:<command>`; returns the exit code. */
export async function runDataStore({
  argv,
  env,
  print,
}: {
  /** `import <filmes-dados> <users.sqlite>`, `export <users.sqlite>
   * <folder>` or `nightly`. */
  argv: readonly string[]
  env: Record<string, string | undefined>
  /** Where the outcome's JSON goes. */
  print: (text: string) => void
}): Promise<number> {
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
    print(JSON.stringify(outcome.output))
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
