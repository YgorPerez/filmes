// Fails if the loading screen's chunk of the built site reaches the player's
// (#3777): it is read first, and would run the player's code before its own
// exists. Runs right after `pnpm build`:
//   node scripts/chunk-order.ts
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const ASSETS_DIR = 'frontend/.output/public/assets'

const chunkOf = (file: string) => file.replace(/-[\w-]{8}\.js$/, '')

/** The chunks from `start` to `end` through static imports, or `undefined`
 * when `start` never reaches it. */
export function importPath(
  assetsDir: string,
  start: string,
  end: string,
): string[] | undefined {
  const files = readdirSync(assetsDir).filter((file) => file.endsWith('.js'))
  const from = files.find((file) => chunkOf(file) === start)
  const paths = from ? [[from]] : []
  const seen = new Set(paths.flat())
  for (const path of paths) {
    const last = path.at(-1)!
    if (chunkOf(last) === end) return path.map(chunkOf)
    const code = readFileSync(join(assetsDir, last), 'utf8')
    for (const [, file] of code.matchAll(
      /(?:from|import)\s*["']\.\/([^"']+\.js)["']/g,
    ))
      if (file && files.includes(file) && !seen.has(file)) {
        seen.add(file)
        paths.push([...path, file])
      }
  }
  return undefined
}

if (import.meta.main) {
  const assetsDir = resolve(import.meta.dirname, '..', ASSETS_DIR)
  if (!existsSync(assetsDir)) {
    console.error(`[chunk-order] ${assetsDir} not found: run pnpm build first.`)
    process.exit(2)
  }
  const loop = importPath(assetsDir, 'player-loading-screen', 'finder-player')
  if (loop) {
    console.error(
      `[chunk-order] the loading screen runs before the player it imports: ${loop.join(' > ')}.`,
    )
    process.exit(1)
  }
}
