// `pnpm build` for an e2e run, in a process of its own: whoever started
// this holds its standard input, and when that closes the build ends with
// all the processes under it (#2886).
import { spawn, spawnSync } from 'node:child_process'
import { SOURCE_MAPS_KEY } from './source-maps-key.ts'

const windows = process.platform === 'win32'
const build = spawn('pnpm', ['build'], {
  stdio: ['ignore', 'inherit', 'inherit'],
  shell: windows,
  env: {
    ...process.env,
    FILMES_SOURCE_MAPS_KEY: SOURCE_MAPS_KEY,
    // The offer needs an address before the store has the extension (#3116).
    FINDER_EXTENSION: 'e2e-extension',
  },
  // A process group of its own, which is ended as one.
  detached: !windows,
  // On Windows this process has no console, so its children would each open
  // a window.
  windowsHide: true,
})
build.on('error', () => process.exit(1))
build.on('exit', (code) => process.exit(code ?? 1))

function end() {
  if (build.pid !== undefined)
    if (windows)
      spawnSync('taskkill', ['/pid', String(build.pid), '/t', '/f'], {
        windowsHide: true,
      })
    else process.kill(-build.pid, 'SIGKILL')
  process.exit(1)
}
process.stdin.on('end', end).on('error', end).resume()
