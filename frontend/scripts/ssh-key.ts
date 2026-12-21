// `VPS_SSH_KEY` is the whole private key or the path to one. `ssh -i` only
// reads a file, so the whole key goes to a `600` file that has no name: it is
// unlinked before the key is written, and `ssh` opens it through this
// process's descriptor. The system frees it when the process ends, by any
// signal too (#2682). A signal handler could not do that: the deploy waits
// for `ssh` in `spawnSync`, where no handler runs.
//
// Runs on plain `node`, which reads TypeScript by itself: only syntax it
// strips.

import { existsSync, mkdtempSync, openSync, rmSync, writeSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** The path `ssh -i` receives, or `undefined` without a key. */
export function keyFile(value: string | undefined): string | undefined {
  if (!value) return undefined
  if (!value.includes('PRIVATE KEY-----')) return value
  if (!existsSync('/proc/self/fd'))
    throw new Error(
      'VPS_SSH_KEY holds a whole key, which needs Linux: set it to the path of the key file.',
    )
  const folder = mkdtempSync(join(tmpdir(), 'ssh-key-'))
  let descriptor: number
  try {
    descriptor = openSync(join(folder, 'key'), 'wx+', 0o600)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
  // Without the trailing newline, ssh says the key has an invalid format.
  writeSync(descriptor, value.endsWith('\n') ? value : `${value}\n`)
  return `/proc/${process.pid}/fd/${descriptor}`
}
