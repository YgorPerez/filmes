// The catalog additions of filmes-dados (ADR 0018), as the engine's `DataStore`
// reads them, for the check of the weekly update (`weekly-catalog.ts`), which
// runs this in a container with that folder and no secret. Prints
// `{ "added": [<tconst>…] }`, or the engine's error, and exits with its code.
//
// Runs on plain `node`, which reads TypeScript by itself.

import { DataStore, makeEngine } from '@filmes/engine'
import { Effect } from 'effect'

/** Prints the ids; returns the exit code. */
export async function readAdditions(
  env: Record<string, string | undefined>,
  print: (text: string) => void,
): Promise<number> {
  const engine = makeEngine(env)
  try {
    const { output, exitCode } = await engine.run(
      Effect.gen(function* () {
        const films = yield* (yield* DataStore).catalogAdditions
        return { added: films.map(({ tconst }) => tconst) }
      }),
    )
    print(JSON.stringify(output))
    return exitCode
  } finally {
    await engine.dispose()
  }
}

if (import.meta.main)
  process.exitCode = await readAdditions(process.env, (text) =>
    process.stdout.write(`${text}\n`),
  )
