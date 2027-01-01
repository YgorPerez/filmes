// Each lab preload makes its own copy of the invented Casa. Android's data
// clear alone cannot undo the playback position saved on that server.
import { spawn, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { failureKind } from './failure-kind.ts'

export function labServer() {
  let child: ChildProcess | undefined
  async function stop() {
    if (!child || child.exitCode !== null || child.signalCode !== null) return
    const closed = once(child, 'close')
    child.stdin?.end()
    await closed
  }

  async function start() {
    await stop()
    const server = spawn(
      process.execPath,
      [
        '--import',
        './e2e/end-with-parent.ts',
        '--import',
        './e2e/finder-lab.ts',
        '.output/server/index.mjs',
      ],
      {
        cwd: resolve(import.meta.dirname, '../../frontend'),
        windowsHide: true,
        stdio: ['pipe', 'ignore', 'ignore', 'ipc'],
        env: {
          ...process.env,
          FINDER_FIXTURE_PORT: '5182',
          FINDER_FIXTURE_GOOGLE_PORT: '5181',
        },
      },
    )
    child = server
    let prepared = false
    let failure: string | undefined
    server.on('error', (error) => {
      failure = failureKind(error)
    })
    server.on('message', (message) => {
      if (message === 'lab-ready') prepared = true
    })
    const deadline = Date.now() + 60_000
    while (Date.now() < deadline) {
      if (failure || server.exitCode !== null || server.signalCode !== null)
        throw new Error(
          'fixture_exit_' + (failure ?? server.exitCode ?? server.signalCode),
        )
      if (prepared) {
        try {
          const response = await fetch('http://127.0.0.1:5182/saude', {
            signal: AbortSignal.timeout(2000),
          })
          if (response.ok && !(await response.text()).includes('aquecendo'))
            return
        } catch {
          // The server only starts listening after the preload has finished.
        }
      }
      await delay(100)
    }
    throw new Error('fixture_start_timeout')
  }
  return { start, stop }
}
