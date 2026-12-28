// Preload the same isolated fixture as live.e2e.ts for manual APK validation.
//
//   FINDER_FIXTURE_PORT, FINDER_FIXTURE_GOOGLE_PORT
//     The ports of this machine, 5182 and 5181 without them. The device keeps
//     5182 and 5181 (`fixture-ports.ts`).
import { isMainThread } from 'node:worker_threads'
import {
  answerThisMachine,
  freePortsOrStop,
  GOOGLE,
  reachGoogle,
  SITE,
} from './fixture-ports.ts'

// The engine's worker threads inherit this preload and the variables it set:
// only the main thread prepares the copy and starts the stand-in Google.
if (isMainThread) {
  await freePortsOrStop()
  process.env.E2E_SPECS = 'live.e2e.ts'
  process.env.E2E_PORT = '5180'
  process.env.E2E_GOOGLE_PORT = '5181'
  delete process.env.E2E_SERVERS
  const { prepareRun } = await import('./run.ts')
  await prepareRun()
  const { appEnv } = await import('./servers.ts')
  const file = 'live.e2e.ts'
  process.env.PORT = process.env.E2E_GOOGLE_PORT
  process.env.E2E_GOOGLE_LISTENS_ON = String(GOOGLE.here)
  const { google } = await import('./fake-google.ts')
  process.once('SIGTERM', () => google.close(() => process.exit(0)))
  process.once('SIGINT', () => google.close(() => process.exit(0)))
  Object.assign(process.env, appEnv(file))
  process.env.HOST = '127.0.0.1'
  process.env.PORT = String(SITE.here)
  answerThisMachine()
}
reachGoogle()
await import('./live-clock.ts')
