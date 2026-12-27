// Where the engine keeps its files on this machine, for `db:pull` and
// `catalog:store` (`localPaths` in `db-build.ts`), from the same variables as
// `db-rebuild.ts`. Prints the outcome's JSON (the paths or `{"error"}`) and
// exits with its code. A process of its own: the caller has the way into the
// VPS, and the engine has code that merged with nobody reading it (#2923).
//
// Runs on plain `node`, which reads TypeScript by itself.

import { localPaths, makeEngine } from '@filmes/engine'

const engine = makeEngine(process.env)
try {
  const outcome = await engine.run(localPaths)
  process.stdout.write(`${JSON.stringify(outcome.output)}\n`)
  process.exitCode = outcome.exitCode
} finally {
  await engine.dispose()
}
