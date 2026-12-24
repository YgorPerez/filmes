// Names the code the seed rankings of the Grade de sementes come from, so a
// deploy that leaves it as it was starts from the rankings the live app
// measured (`FILMES_RANKING_CODE`, `RestartStore`, #3429). `deploy.yml` calls
// it like this, from `frontend/`:
//
//   node scripts/ranking-code.ts
//
// The name is a hash of the bundle of
// `packages/engine/src/recommendation/ranking-code.ts`, which keeps only the
// functions and constants that file can reach, whatever else their modules
// have. What a bundle cannot show goes in beside it: the dependencies' versions, the
// image's Node, and the config the SQL functions read. The weights are in the
// rankings' key by themselves.

import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { build } from 'vite-plus'

const BESIDE = [
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'frontend/Dockerfile',
  // The pairs `other_releases()` hides.
  'config/other_releases.toml',
]

/** Effect's constructors: a schema or a service nobody reaches is no part of
 * what a ranking runs. */
const PURE = [
  'Array',
  'Arr',
  'Config',
  'Context',
  'Data',
  'Effect',
  'Layer',
  'Option',
  'Schema',
  'Stream',
]

/** The name of the ranking's code in the checkout at `root`. */
export async function rankingCode(root: string) {
  const built = await build({
    configFile: false,
    root,
    logLevel: 'silent',
    build: {
      ssr: join(root, 'packages/engine/src/recommendation/ranking-code.ts'),
      write: false,
      target: 'node24',
      minify: true,
      rolldownOptions: {
        external: /^[^./]/,
        treeshake: {
          moduleSideEffects: false,
          propertyReadSideEffects: false,
          manualPureFunctions: PURE,
        },
      },
    },
  })
  if (!('output' in built)) throw new Error('The ranking has no one bundle.')
  const hash = createHash('sha256')
  for (const file of built.output)
    hash.update('code' in file ? file.code : file.source)
  for (const file of BESIDE) hash.update(readFileSync(join(root, file)))
  return hash.digest('hex').slice(0, 32)
}

if (import.meta.main)
  console.log(await rankingCode(resolve(import.meta.dirname, '../..')))
