import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'
import { tempFolder } from '../../packages/engine/test/temp-folder.ts'
import { keyFile } from './ssh-key.ts'

// Not a real key: only the markers `keyFile` looks for.
const KEY =
  '-----BEGIN OPENSSH PRIVATE KEY-----\nnot-a-key\n-----END OPENSSH PRIVATE KEY-----'

/** A deploy's shape: another program reads the key, then the script waits
 * in `spawnSync`, as it does for `ssh`, until its input ends. */
const DEPLOY = `
  import { spawnSync } from 'node:child_process'
  import { keyFile } from './scripts/ssh-key.ts'
  const file = keyFile(process.env.VPS_SSH_KEY)
  spawnSync('cat', [file], { stdio: 'inherit' })
  spawnSync('cat', { stdio: 'inherit' })
`

describe.skipIf(process.platform !== 'linux')('the key of a deploy', () => {
  it.each(['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGKILL'] as const)(
    'leaves no file when %s stops it, and the parent sees the signal',
    async (signal) => {
      const temporary = tempFolder('ssh-key-test')
      const deploy = spawn(
        process.execPath,
        ['--input-type=module', '-e', DEPLOY],
        {
          cwd: join(import.meta.dirname, '..'),
          env: { VPS_SSH_KEY: KEY, TMPDIR: temporary, PATH: process.env.PATH },
          stdio: ['pipe', 'pipe', 'inherit'],
        },
      )
      let read = ''
      for await (const chunk of deploy.stdout.iterator({
        destroyOnReturn: false,
      })) {
        read += String(chunk)
        if (read.endsWith('KEY-----\n')) break
      }
      expect(read).toBe(`${KEY}\n`)

      const exited = once(deploy, 'exit')
      deploy.kill(signal)
      expect(await exited).toEqual([null, signal])
      deploy.stdin.destroy()
      expect(readdirSync(temporary)).toEqual([])
    },
  )
})

describe('the key ssh -i reads', () => {
  it('without a key, there is no file', () => {
    expect(keyFile(undefined)).toBeUndefined()
    expect(keyFile('')).toBeUndefined()
  })

  it('a path goes as it came', () => {
    expect(keyFile('/home/me/.ssh/filmes-deploy')).toBe(
      '/home/me/.ssh/filmes-deploy',
    )
  })

  it.skipIf(process.platform !== 'linux')(
    'a whole key goes to a file only its owner reads, with the newline ssh needs',
    () => {
      const file = keyFile(KEY) ?? ''

      expect(readFileSync(file, 'utf8')).toBe(`${KEY}\n`)
      expect(statSync(file).mode & 0o777).toBe(0o600)
    },
  )
})
