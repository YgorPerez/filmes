// The engine's `rebuild` as a process, for `db:publish --build`
// (`db-build.ts`): the whole environment comes from the variables
// (`FILMES_CONFIG`, `FILMES_DADOS`, `FILMES_BANCO`, the dumps in
// `FILMES_CATALOGO` or `[paths] catalog` of the config's `local.toml`).
// Prints the outcome's JSON (`{"database", "tables"}` or `{"error"}`) and
// exits with its code. It refuses a manifest without a group of dumps the
// engine loads, unless `--allow-missing-dumps` is passed: the rebuild itself
// only leaves out what they give (#3808). A process of its own, so the 16-minute build of the
// real catalog does not make `db:publish` asynchronous.
//
// Runs on plain `node`, which reads TypeScript by itself.

import { makeEngine, missingDumps, rebuild } from '@filmes/engine'
import { ALLOW_MISSING_DUMPS } from './db-build.ts'

const engine = makeEngine(process.env)

/** The error of a manifest that lacks dumps, or null. */
const refusal = async () => {
  if (process.argv.includes(ALLOW_MISSING_DUMPS)) return null
  const { exitCode, output } = await engine.run(missingDumps)
  // The rebuild says what is wrong with the environment.
  if (exitCode !== 0 || output.length === 0) return null
  return {
    exitCode: 1,
    output: {
      error: {
        code: 'invalid_versions',
        message: `the manifest of the dumps has no ${output.join(', ')}, and the database would come without what they give. Bring them with pnpm catalog:update, or pass ${ALLOW_MISSING_DUMPS} to build without them.`,
      },
    },
  }
}

try {
  const outcome = (await refusal()) ?? (await engine.run(rebuild))
  process.stdout.write(`${JSON.stringify(outcome.output)}\n`)
  process.exitCode = outcome.exitCode
} finally {
  await engine.dispose()
}
