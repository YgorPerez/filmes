// `pnpm data:import` and `pnpm data:export` (#477): filmes-dados into
// users.sqlite and back, by the engine's `importData` and `exportData`.
// From the repository root:
//
//   pnpm data:import <filmes-dados> <users.sqlite>
//   pnpm data:export <users.sqlite> <folder>
//
// The import takes a clean work tree into an empty users.sqlite; the export
// writes the tree, removes what the store no longer has and leaves `.git`
// alone. The outcome's JSON (counts and the HEAD, never content) goes to
// stdout. The config is the repo's `config/` unless `FILMES_CONFIG` says
// otherwise; no derived database is opened.
//
// Runs on plain `node`, which reads TypeScript by itself.

import { join, resolve } from 'node:path'
import { exportData, importData, makeEngine, type Engine } from '@filmes/engine'
import { REPO } from './db-build.ts'

const USAGE = [
  'Usage: pnpm data:import <filmes-dados> <users.sqlite>',
  '       pnpm data:export <users.sqlite> <folder>',
].join('\n')

/** The operation and its users.sqlite, from the command line. */
const parse = (argv: readonly string[]) => {
  const [command, first, second, ...rest] = argv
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
  /** `import <filmes-dados> <users.sqlite>` or `export <users.sqlite> <folder>`. */
  argv: readonly string[]
  env: Record<string, string | undefined>
  /** Where the outcome's JSON goes. */
  print: (text: string) => void
}): Promise<number> {
  const parsed = parse(argv)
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
