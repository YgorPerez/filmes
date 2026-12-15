export {}
// Preload the same isolated fixture as live.e2e.ts for manual APK validation.
process.env.E2E_SPECS = 'live.e2e.ts'
process.env.E2E_PORT = '5180'
process.env.E2E_GOOGLE_PORT = '5181'
delete process.env.E2E_SERVERS
const { appEnv } = await import('../playwright.config.ts')
const { serverOf } = await import('./servers.ts')
const file = 'live.e2e.ts'
process.env.PORT = process.env.E2E_GOOGLE_PORT
const { google } = await import('./fake-google.ts')
process.once('SIGTERM', () => google.close(() => process.exit(0)))
process.once('SIGINT', () => google.close(() => process.exit(0)))
for (const entry of appEnv(serverOf(file), file)) {
  const at = entry.indexOf('=')
  process.env[entry.slice(0, at)] = entry.slice(at + 1)
}
process.env.HOST = '127.0.0.1'
await import('./live-clock.ts')
