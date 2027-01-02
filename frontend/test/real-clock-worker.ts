// A thread of its own, which its test can end when nothing runs in it any more.
import { fileURLToPath } from 'node:url'
import { parentPort } from 'node:worker_threads'
import { runnerImport } from 'vite'

// The timers of a play do not keep a thread alive by themselves, as a server does.
const alive = setInterval(() => {}, 1000)
const { module } = await runnerImport<typeof import('./real-clock-play')>(
  fileURLToPath(new URL('real-clock-play.ts', import.meta.url)),
  { configFile: false, logLevel: 'silent' },
)
parentPort!.postMessage('began')
parentPort!.postMessage(await module.playAll())
clearInterval(alive)
