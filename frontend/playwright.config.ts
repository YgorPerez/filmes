// The app in the browser, over the build's SSR server (`pnpm build`), as it
// goes to production, with a stand-in for Google (`e2e/fake-google.ts`) and
// the engine's fixture: the fixture's Pessoas in English (Bruno and Vera are
// Donos, Iara is not), the English config and the database the engine's `rebuild` builds
// from `tests/fixture`. `pnpm e2e` builds once and starts the stand-in and
// one app server per e2e file, each over a copy of its own
// (`e2e/servers.ts`). The files end in `.e2e.ts`, so Vitest leaves them
// alone.

import { generateKeyPairSync } from 'node:crypto'
import { cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { defineConfig, devices } from '@playwright/test'
import buildEngineFixture from '../packages/engine/test/global-setup.ts'
import { FIXTURE_ENV, FIXTURE_TODAY } from '../packages/engine/test/paths.ts'
import {
  E2E_FILES,
  GOOGLE_PORT,
  serverOf,
  type E2EServer,
} from './e2e/servers.ts'

// The copies of the engine's fixture for this run alone (the app may write
// the sources' cache next to the database), built once: the workers read
// this config again and inherit the variable.
if (!process.env.E2E_SERVERS) {
  await buildEngineFixture()
  const servers = mkdtempSync(`${tmpdir()}/e2e-servers-`)
  process.env.E2E_SERVERS = servers
  // Not in a `globalTeardown`: it runs while the servers still write here,
  // and not at all after `--list` or a server that did not start (#2682).
  process.on('exit', () => rmSync(servers, { recursive: true, force: true }))
  for (const file of E2E_FILES) {
    const { engine } = serverOf(file)
    mkdirSync(engine, { recursive: true })
    cpSync(process.env[FIXTURE_ENV]!, engine, { recursive: true })
  }
}

// A throwaway VAPID key for this run, in the format of `prepare-vps.sh`
// (base64 PKCS#8 P-256): with it the servers say the avisos are on, as in
// production. Every endpoint the e2e stores is on the stand-in Google
// (`localPushEndpoint`), so a push never leaves the machine.
process.env.E2E_VAPID_KEY ??= generateKeyPairSync('ec', { namedCurve: 'P-256' })
  .privateKey.export({ format: 'der', type: 'pkcs8' })
  .toString('base64')

// The files whose server keeps the Pessoas in users.sqlite (#465), empty
// at the start: deleting an account (#606) runs only there.
const SQLITE_STORE = new Set(['account-delete.e2e.ts'])

export const appEnv = (
  { port, origin, engine, authDatabase }: E2EServer,
  file: string,
) => [
  ...(SQLITE_STORE.has(file)
    ? ['FILMES_DATA_STORE=sqlite', `FILMES_USERS_DB=${engine}/users.sqlite`]
    : []),
  `APP_ORIGIN=${origin}`,
  'GOOGLE_CLIENT_ID=e2e',
  'GOOGLE_CLIENT_SECRET=e2e',
  `GOOGLE_STUB_ORIGIN=http://localhost:${GOOGLE_PORT}`,
  // The subtitles addon answers from the fake server, never the network (#1942).
  `FILMES_OPENSUBTITLES_URL=http://localhost:${GOOGLE_PORT}/opensubtitles-v3/`,
  // So do the debrid services' account checks (#2134).
  `FILMES_DEBRID_URL=http://localhost:${GOOGLE_PORT}/debrid/`,
  // And DeepL checks a Casa's key there (#2133).
  `FILMES_DEEPL_URL=http://localhost:${GOOGLE_PORT}/deepl/`,
  `AUTH_DATABASE_PATH=${authDatabase}`,
  `DATA_REPO_PATH=${engine}/data`,
  `FILMES_CONFIG=${engine}/config`,
  `FILMES_DATABASE=${engine}/filmes.sqlite`,
  `FILMES_HOJE=${FIXTURE_TODAY}`,
  // Operações: the Catalog `evaluate` measures, and its reports' folder.
  'FILMES_CATALOGO=../tests/fixture/catalogo',
  `FILMES_AVALIACOES=${engine}/evaluations`,
  // Recorded answers, never the network: with a key, TMDB answers from the
  // recordings too (the Imports' queue), and OMDb and Does the Dog Die (the
  // child and trigger Restrições of a new Session).
  'FILMES_GRAVACOES=../tests/fixture/gravacoes',
  'FILMES_TMDB_CHAVE=e2e',
  'FILMES_OMDB_CHAVE=e2e',
  'FILMES_DDD_CHAVE=e2e',
  'FILMES_DEBRID_CHAVE=e2e-debrid-encryption-key',
  `FILMES_VAPID_CHAVE=${process.env.E2E_VAPID_KEY}`,
  `PORT=${port}`,
  // Nor does the resolver ask the public trackers (#2814).
  'FILMES_SEED_SCRAPE=off',
  // The Casa's torrent addons answer from `torrent-addons.ts` at a host that
  // never resolves; the other files' servers run with the addons off.
  ...(file === 'webrtc-signaling.e2e.ts'
    ? ['FILMES_TORRENTIO_URL=https://torrentio.test/']
    : []),
]

/** What a file's server loads first: the fixture's playback sources and a
 * clock the test moves (`live-clock.ts`), or the Casa's torrent addons
 * answering from the test (`torrent-addons.ts`, #2574). */
function preload(file: string) {
  if (file === 'webrtc-signaling.e2e.ts')
    return '--import ./e2e/torrent-addons.ts '
  return [
    'live.e2e.ts',
    'playback.e2e.ts',
    'browser-torrent.e2e.ts',
    'playback-layout.e2e.ts',
    'subtitle-sync.e2e.ts',
    'subtitle-appearance.e2e.ts',
    'embedded-audio.e2e.ts',
    'sustained-playback.e2e.ts',
  ].includes(file)
    ? '--import ./e2e/live-clock.ts '
    : ''
}

// Playwright starts the web servers one after the other: the first file's
// builds the app, and the others serve that build. With `E2E_BUILT`, the
// build is already there (CI builds in a step of its own, #1192).
const build = process.env.E2E_BUILT ? '' : 'pnpm build && '
const appServers = E2E_FILES.map((file, index) => {
  const server = serverOf(file)
  return {
    command: `${index === 0 ? build : ''}${appEnv(server, file).join(' ')} node ${preload(file)}.output/server/index.mjs`,
    url: `${server.origin}/entrar`,
    reuseExistingServer: false,
    stdout: 'ignore' as const,
    stderr: 'pipe' as const,
    timeout: index === 0 ? 180_000 : 60_000,
  }
})

export default defineConfig({
  testDir: './e2e',
  // Only the files that have a server: a positional `shows.e2e.ts` is a
  // substring filter that would also run `household-shows.e2e.ts`.
  testMatch: E2E_FILES.map((file) => `**/${file}`),
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: 'list',
  // `baseURL` is each file's server, from `test` in `e2e/support.ts`.
  use: {
    // The Chrome installed on the machine; GitHub's ubuntu image has it too.
    channel: 'chrome',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'mobile',
      // The phone runs only the tests whose assertions depend on its layout
      // (the bottom tabs, a sheet, a sticky bar, the swipe, a capture at
      // 390), tagged `@layout`; `E2E_ALL_MOBILE=1` runs it on every test,
      // as the night does (#1193).
      grep: process.env.E2E_ALL_MOBILE === '1' ? undefined : /@layout/u,
      use: { ...devices['Pixel 7'], channel: 'chrome' },
    },
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], channel: 'chrome' },
    },
  ],
  webServer: [
    {
      command: `PORT=${GOOGLE_PORT} node e2e/fake-google.ts`,
      url: `http://localhost:${GOOGLE_PORT}/`,
      reuseExistingServer: false,
    },
    ...appServers,
  ],
})
