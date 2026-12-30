// From frontend: node --import ./e2e/playback-replay.ts .output/server/index.mjs
import { isMainThread } from 'node:worker_threads'
import './finder-fixture.ts'
import { preparePlayback, replaySources } from './playback-catalog.ts'

if (isMainThread) preparePlayback(process.env.FILMES_DATABASE!)
process.env.FILMES_HOJE = '2026-12-30'
// The fixture preload resets sources in workers too. Keep only the six controls.
process.env.FILMES_PLAYBACK_SOURCES = JSON.stringify(
  replaySources(process.env.GOOGLE_STUB_ORIGIN!),
)
