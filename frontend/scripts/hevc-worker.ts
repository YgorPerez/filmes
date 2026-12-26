// The HEVC decoder (@hevcjs/mediabunny-plugin) carries its worker as a
// string, which JS minification leaves as the library wrote it, comments and
// all. The build compacts it here. Its top-level names stay: the WebAssembly
// glue finds them.
import { runInNewContext } from 'node:vm'
import { minifySync, type Plugin } from 'vite-plus'

const WORKER = /(?<=const script = )'(?:\\.|[^'\\])*'/

/** The library's module with its worker compacted. */
export function compactWorker(module: string): string {
  const written = WORKER.exec(module)?.[0]
  if (!written)
    throw new Error('@hevcjs/mediabunny-plugin has no worker to compact')
  const { code, errors } = minifySync(
    'hevc-worker.js',
    String(runInNewContext(written)),
    { compress: true, mangle: { toplevel: false } },
  )
  // What does not parse comes back empty.
  if (errors.length)
    throw new Error('The HEVC worker did not compact', { cause: errors })
  return module.replace(written, () => JSON.stringify(code))
}

export const compactHevcWorker = (): Plugin => ({
  name: 'compact-hevc-worker',
  apply: 'build',
  transform: {
    filter: {
      id: /[/\\]@hevcjs[/\\]mediabunny-plugin[/\\]dist[/\\]index\.js$/,
    },
    handler: (code) => ({ code: compactWorker(code), map: null }),
  },
})
