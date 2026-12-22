// Preload the same isolated fixture as live.e2e.ts for manual APK validation.
import { isMainThread } from 'node:worker_threads'

// The engine's worker threads inherit this preload and the variables it set:
// only the main thread prepares the copy and starts the stand-in Google.
if (isMainThread) {
  process.env.E2E_SPECS = 'live.e2e.ts'
  process.env.E2E_PORT = '5180'
  process.env.E2E_GOOGLE_PORT = '5181'
  delete process.env.E2E_SERVERS
  const { prepareRun } = await import('./run.ts')
  await prepareRun()
  const { appEnv } = await import('./servers.ts')
  const file = 'live.e2e.ts'
  process.env.PORT = process.env.E2E_GOOGLE_PORT
  const { google } = await import('./fake-google.ts')
  process.once('SIGTERM', () => google.close(() => process.exit(0)))
  process.once('SIGINT', () => google.close(() => process.exit(0)))
  Object.assign(process.env, appEnv(file))
  process.env.HOST = '127.0.0.1'
}
await import('./live-clock.ts')
