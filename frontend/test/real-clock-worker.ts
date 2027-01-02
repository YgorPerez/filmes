// A thread of its own, which its test can end when nothing runs in it any more.
import { fileURLToPath } from 'node:url'
import { parentPort, workerData } from 'node:worker_threads'
import { runnerImport } from 'vite'

// The timers of a play do not keep a thread alive by themselves, as a server does.
const alive = setInterval(() => {}, 1000)
const { module } = await runnerImport<typeof import('./real-clock-play')>(
  fileURLToPath(new URL('real-clock-play.ts', import.meta.url)),
  { configFile: false, logLevel: 'silent' },
)
parentPort!.postMessage('began')
const plays = {
  all: module.playAll,
  unread: () => module.playUnread(false),
  picked: module.playPickedAgain,
  links: module.playLinks,
  disagrees: () => module.playUnread(true),
}
parentPort!.postMessage(await plays[workerData as keyof typeof plays]())
clearInterval(alive)
