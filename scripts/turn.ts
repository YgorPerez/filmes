import { once } from 'node:events'
import { connect, createServer } from 'node:net'
import { setTimeout as sleep } from 'node:timers/promises'

/** Holds `port` on this machine, or `undefined` when someone has it. The
 * system frees it when the process ends, however it ends, so a killed run
 * never leaves its turn taken. */
async function hold(port: number) {
  const waiters = new Set<{ destroy(): void }>()
  const server = createServer((waiting) => {
    // Whoever waits hangs up when it likes.
    waiting.on('error', () => waiting.destroy())
    waiters.add(waiting)
    waiting.on('close', () => waiters.delete(waiting))
  })
  try {
    server.listen(port, '127.0.0.1')
    await once(server, 'listening')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EADDRINUSE') return undefined
    throw error
  }
  return () => {
    server.close()
    for (const waiting of waiters) waiting.destroy()
  }
}

/** Resolves when whoever holds `port` lets it go. */
async function freed(port: number, signal: AbortSignal) {
  const holder = connect({ port, host: '127.0.0.1', signal })
  holder.resume()
  await new Promise<void>((resolve) => {
    // The `close` that follows says the same; a refused connection means
    // the holder left before we reached it.
    holder.on('error', () => resolve())
    holder.on('close', () => resolve())
  })
}

/** Waits for one of `ports`, one per run the machine takes at once, and
 * gives what releases it. `onWait` runs once, when every one is taken. */
export async function takeTurn(
  ports: readonly number[],
  onWait: () => void,
): Promise<() => void> {
  for (let waited = false; ; waited = true) {
    for (const port of ports) {
      const release = await hold(port)
      if (release) return release
    }
    if (!waited) onWait()
    const waiting = new AbortController()
    await Promise.race(ports.map((port) => freed(port, waiting.signal)))
    waiting.abort()
    // Another program on the port may hang up at once: do not spin on it.
    await sleep(200)
  }
}
