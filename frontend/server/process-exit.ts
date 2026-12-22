// How the built server's process ends (#2886), before it listens.
import { definePlugin } from 'nitro'

/** srvx gives the requests in progress 5 s on SIGTERM and SIGINT, then
 * closes their connections. It never closes a WebSocket (a TV, a page that
 * plays a torrent) nor waits for a worker thread, and either holds the
 * process: past this it exits, well inside the deploy's `docker stop`. */
const EXIT_AFTER_MS = 7000

export default definePlugin(() => {
  // Whoever read the output may be gone. Without a listener the failed
  // write is an uncaught exception, which nitro logs to the same closed
  // pipe: a loop that never lets a signal in.
  for (const output of [process.stdout, process.stderr])
    output.on('error', () => {})
  for (const signal of ['SIGTERM', 'SIGINT'] as const)
    process.once(signal, () => {
      setTimeout(() => process.exit(0), EXIT_AFTER_MS).unref()
    })
})
