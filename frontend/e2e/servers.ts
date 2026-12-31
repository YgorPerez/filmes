// One app server per e2e file, each over a copy of the engine's fixture of
// its own: what one file writes (a Feedback, a Já vi, an import) never
// changes what another file reads, however many workers run at once. The
// two projects of a file share its copy. The copy is made and the server
// started when the file's first test needs them (#2886): `run.ts` holds the
// servers, and `server-test.ts` asks it for each test's.

import { SOURCE_MAPS_KEY } from './source-maps-key.ts'
import {
  appendFileSync,
  readFileSync,
  writeFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
} from 'node:fs'
import { createServer } from 'node:net'
import { basename, join } from 'node:path'
import { FIXTURE_TODAY } from '../../packages/engine/test/paths.ts'
import {
  makeAnime,
  addThemes,
  addWatchOrder,
} from '../../packages/engine/test/make-anime.ts'
import { addReleases } from '../../packages/engine/test/releases.ts'
import { lengthenCatalog } from './long-catalog.ts'
import { addMalFilms } from './mal-films.ts'
import { recordPosters } from './shelf-posters.ts'
import { fillTitles } from './title-fixture.ts'

/** The e2e files this run serves, in a stable order: each one's place gives
 * its port. `E2E_SPECS` (space-separated names, as the PR's CI passes the
 * affected ones) serves only those; without it, every file. */
const only = process.env.E2E_SPECS?.split(/\s+/).filter(Boolean)
export const E2E_FILES = readdirSync(import.meta.dirname)
  .filter((name) => name.endsWith('.e2e.ts'))
  .filter((name) => !only?.length || only.includes(name))
  .sort()

/** Whether every port of the block at `base` is free. */
async function freeBlock(base: number) {
  const probes = Array.from({ length: E2E_FILES.length + 2 }, (_, index) => {
    const probe = createServer()
    return {
      probe,
      free: new Promise<boolean>((resolve) => {
        probe.once('error', () => resolve(false))
        probe.listen(base + index, () => resolve(true))
      }),
    }
  })
  const free = await Promise.all(probes.map((port) => port.free))
  await Promise.all(
    probes.map(
      ({ probe }) =>
        new Promise<void>((resolve) => probe.close(() => resolve())),
    ),
  )
  return free.every(Boolean)
}

/** A block of ports for this run, below the ones the system hands out: two
 * runs on one machine start looking at different ones. */
async function freePorts() {
  for (let turn = 0; turn < 100; turn++) {
    const base = 20_000 + ((process.pid + turn) % 100) * 100
    if (await freeBlock(base)) return base
  }
  throw new Error('no free ports for the e2e servers')
}

/** The first port; the stand-in Google takes the next one by default, and
 * the files' servers the ones after it. The workers inherit the choice. */
process.env.E2E_PORT ??= String(await freePorts())
const BASE_PORT = Number(process.env.E2E_PORT)

/** The stand-in Google's port (`fake-google.ts`). */
export const GOOGLE_PORT = Number(process.env.E2E_GOOGLE_PORT ?? BASE_PORT + 1)

/** A push endpoint on the stand-in Google, which takes every push with a
 * 201: the servers have a VAPID key, so a stored subscription may get an
 * Aviso, and no test reaches the network. */
export const localPushEndpoint = (name: string) =>
  `http://localhost:${GOOGLE_PORT}/push/${name}`

/** Where one e2e file's server listens and what it reads and writes. */
export interface E2EServer {
  readonly port: number
  readonly origin: string
  /** The engine's fixture copy: `config/`, `data/` and the database. */
  readonly engine: string
  readonly authDatabase: string
}

/** The run's own copy of the engine's fixture, in `E2E_SERVERS`: another
 * run in this checkout may replace the cached one meanwhile. */
export const FIXTURE = '.fixture'
/** The same after the daily read of the Lançamentos: no page waits for the
 * shows (spec #4076), so the files about them start with them read. */
export const FIXTURE_READ = '.fixture-read'
const READ_FILES = new Set(['gallery', 'link-preview', 'releases'])

/** The timings that ask whose picture each card shows (`shelf-posters.ts`). */
const OWN_POSTERS = new Set([
  'flow-baselines',
  'shelf-navigation',
  'search-results',
  'title-pages',
  'long-lists',
])

/** The daily read can start as soon as the server does. Give it the same
 * episodes and airtimes as the test before it can cache an empty day. */
function prepareBroadcasts({ config }: Copy) {
  const root = join(config, '..')
  const recordings = join(root, 'broadcasts')
  const tmdb = join(recordings, 'tmdb')
  cpSync(
    join(import.meta.dirname, '../../tests/fixture/gravacoes'),
    recordings,
    {
      recursive: true,
    },
  )
  makeAnime({ database: join(root, 'filmes.sqlite') }, 'tt9050701')
  appendFileSync(
    join(root, 'config/anime_ids.toml'),
    `
[[entries]]
site = "simkl"
id = 931899
title = "tt9050701"
ranges = [{ first = 1, last = 1, season = 2, episode = 1 }]
`,
  )
  writeFileSync(
    join(recordings, 'anime/calendar-2026-11.json'),
    JSON.stringify({
      calendar: [
        {
          simkl_id: 931899,
          date: '2026-11-24T01:30:00Z',
          has_time: true,
          episode: { episode: 1 },
        },
      ],
      metadata: { 931899: { url: '/anime/931899/attack-on-titan' } },
    }),
  )
  const season = join(tmdb, 'episodios-tv-65001-1.json')
  writeFileSync(
    season,
    readFileSync(season, 'utf8').replace('2026-11-19', '2026-11-23'),
  )
}

/** What a file adds to its copy before its server starts: the server reads
 * the config once, so a `beforeAll` is too late for it. */
const PREPARE = new Map<string, (copy: Copy) => void>([
  ['home-episodes', prepareBroadcasts],
  ['one-entry', addReleases],
  ['anime-themes', addThemes],
  ['watch-order', addWatchOrder],
  ...[...OWN_POSTERS].map(
    (name) =>
      [
        name,
        ({ database, config }: Copy) => {
          if (name === 'long-lists') lengthenCatalog(database)
          recordPosters(database, join(config, '../recordings'))
        },
      ] as const,
  ),
  // Its own preparation, which records the posters too.
  [
    'title-pages',
    ({ database, config }) =>
      fillTitles(database, join(config, '../recordings')),
  ],
  ['services-mal', addMalFilms],
])
interface Copy {
  readonly database: string
  readonly config: string
}

/** The fixture's copy for one file in `folder`, once: the server or a
 * worker's `beforeAll` may be the first to need it, and the one that comes
 * second takes what is there. */
function copyFixture(root: string, folder: string) {
  if (existsSync(folder)) return
  const own = `${folder}.${process.pid}`
  mkdirSync(own)
  const engine = join(own, 'engine')
  const fixture = READ_FILES.has(basename(folder)) ? FIXTURE_READ : FIXTURE
  cpSync(join(root, fixture), engine, { recursive: true })
  PREPARE.get(basename(folder))?.({
    database: join(engine, 'filmes.sqlite'),
    config: join(engine, 'config'),
  })
  try {
    renameSync(own, folder)
  } catch (error) {
    rmSync(own, { recursive: true, force: true })
    if (!existsSync(folder)) throw error
  }
}

/** The server of the e2e file at `path`, under `E2E_SERVERS`, the folder of
 * this run's copies. */
export function serverOf(path: string): E2EServer {
  const name = basename(path)
  const index = E2E_FILES.indexOf(name)
  const root = process.env.E2E_SERVERS
  if (index < 0 || !root) throw new Error(`no e2e server for ${path}`)
  const folder = join(root, name.replace(/\.e2e\.ts$/u, ''))
  copyFixture(root, folder)
  const port = BASE_PORT + 2 + index
  return {
    port,
    origin: `http://localhost:${port}`,
    engine: join(folder, 'engine'),
    authDatabase: join(folder, 'auth.sqlite'),
  }
}

// The files whose server keeps the Pessoas in users.sqlite (#465), empty
// at the start: deleting an account (#606) runs only there.
const SQLITE_STORE = new Set(['account-delete.e2e.ts'])

/** In each address of `OPERATIONS_ADDONS`: no page may show it. */
export const ADDON_SECRET = 'fake-addon-secret-e2e'
/** The addons Operações lists (#3606), on the stand-in Google: one finds
 * nothing and the other throttles. */
const OPERATIONS_ADDONS = JSON.stringify(
  ['livre', 'lotado'].map((name) => ({
    name,
    url: `http://localhost:${GOOGLE_PORT}/addons/${ADDON_SECRET}/${name}/`,
  })),
)

function cinemaReplay(file: string): Record<string, string> {
  if (file === 'film-comparison.e2e.ts')
    return { E2E_FILM_CINEMAS: '1', E2E_COMPARE: '1' }
  if (file === 'film-cinemas-unavailable.e2e.ts')
    return { E2E_FILM_CINEMAS: 'offline' }
  if (file === 'film-cinemas.e2e.ts' || file === 'explore-cinema.e2e.ts')
    return { E2E_FILM_CINEMAS: '1' }
  return {}
}

/** The variables of a file's server. */
export function appEnv(file: string): Record<string, string> {
  const { port, origin, engine, authDatabase } = serverOf(file)
  return {
    ...(SQLITE_STORE.has(file) && {
      FILMES_DATA_STORE: 'sqlite',
      FILMES_USERS_DB: `${engine}/users.sqlite`,
    }),
    ...cinemaReplay(file),
    APP_ORIGIN: origin,
    GOOGLE_CLIENT_ID: 'e2e',
    GOOGLE_CLIENT_SECRET: 'e2e',
    GOOGLE_STUB_ORIGIN: `http://localhost:${GOOGLE_PORT}`,
    // The subtitles addon answers from the fake server, never the network (#1942).
    FILMES_OPENSUBTITLES_URL: `http://localhost:${GOOGLE_PORT}/opensubtitles-v3/`,
    // So do the debrid services' account checks (#2134).
    FILMES_DEBRID_URL: `http://localhost:${GOOGLE_PORT}/debrid/`,
    // And DeepL checks a Casa's key there (#2133).
    FILMES_DEEPL_URL: `http://localhost:${GOOGLE_PORT}/deepl/`,
    AUTH_DATABASE_PATH: authDatabase,
    DATA_REPO_PATH: `${engine}/data`,
    FILMES_CONFIG: `${engine}/config`,
    FILMES_DATABASE: `${engine}/filmes.sqlite`,
    FILMES_HOJE: FIXTURE_TODAY,
    // Operações: the Catalog `evaluate` measures, and its reports' folder.
    FILMES_CATALOGO: '../tests/fixture/catalogo',
    FILMES_AVALIACOES: `${engine}/evaluations`,
    // Recorded answers, never the network: with a key, TMDB answers from the
    // recordings too (the Imports' queue), and OMDb and Does the Dog Die (the
    // child and trigger Restrições of a new Session).
    // `trakt.ts`, `anilist.ts` and `mal.ts` answer for the network there, and
    // refuse the rest of it.
    ...(![
      'services.e2e.ts',
      'services-anilist.e2e.ts',
      'services-mal.e2e.ts',
    ].includes(file) && {
      FILMES_GRAVACOES: OWN_POSTERS.has(basename(file, '.e2e.ts'))
        ? `${engine}/recordings`
        : '../tests/fixture/gravacoes',
    }),
    ...(file === 'home-episodes.e2e.ts' && {
      FILMES_GRAVACOES: join(engine, 'broadcasts'),
      FILMES_SIMKL_CLIENT_ID: 'e2e',
      TZ: 'UTC',
    }),
    // Without it the site has no anime calendar (#4207).
    ...(file === 'releases.e2e.ts' && { FILMES_SIMKL_CLIENT_ID: 'e2e' }),
    FILMES_TMDB_CHAVE: 'e2e',
    FILMES_OMDB_CHAVE: 'e2e',
    FILMES_DDD_CHAVE: 'e2e',
    FILMES_DEBRID_CHAVE: 'e2e-debrid-encryption-key',
    FILMES_VAPID_CHAVE: `${process.env.E2E_VAPID_KEY}`,
    // A failed play leaves its Relatório de falha (#2924).
    FILMES_FAILURE_REPORTS: 'on',
    // Its lines are ours (#2929).
    FILMES_SOURCE_MAPS_KEY: SOURCE_MAPS_KEY,
    PORT: String(port),
    // Nor does the resolver ask the public trackers (#2814).
    FILMES_SEED_SCRAPE: 'off',
    // The Casa's torrent addons answer from `torrent-addons.ts` at a host that
    // never resolves; the other files' servers run with the addons off.
    ...(file === 'services.e2e.ts' && {
      FILMES_TRAKT_CLIENT_ID: 'e2e',
    }),
    // The key of the tokens of every connected service, and all Kitsu needs.
    ...(['services.e2e.ts', 'kitsu.e2e.ts'].includes(file) && {
      FILMES_TRAKT_TOKEN_KEY: Buffer.alloc(32, 42).toString('base64'),
    }),
    ...(file === 'services-anilist.e2e.ts' && {
      FILMES_ANILIST_CLIENT_ID: 'e2e',
      FILMES_ANILIST_CLIENT_SECRET: 'e2e-secret',
      FILMES_TRAKT_TOKEN_KEY: Buffer.alloc(32, 42).toString('base64'),
    }),
    ...(file === 'services-mal.e2e.ts' && {
      FILMES_MAL_CLIENT_ID: 'e2e',
      FILMES_MAL_CLIENT_SECRET: 'e2e-secret',
      FILMES_MAL_ON: 'on',
      FILMES_TRAKT_TOKEN_KEY: Buffer.alloc(32, 42).toString('base64'),
    }),
    ...(file === 'operations.e2e.ts' && {
      FILMES_ADDONS: OPERATIONS_ADDONS,
    }),
    // Made up: Google's scripts answer from the test (#4029).
    ...(file === 'cast-receiver.e2e.ts' && {
      FILMES_CAST_RECEIVER: '0A1B2C3D',
    }),
    ...(file === 'webrtc-signaling.e2e.ts' && {
      FILMES_TORRENTIO_URL: 'https://torrentio.test/',
    }),
  }
}

/** What a file's server loads first: the fixture's playback sources and a
 * clock the test moves (`live-clock.ts`), or the Casa's torrent addons
 * answering from the test (`torrent-addons.ts`, #2574). */
export function preload(file: string): string[] {
  // Any Cartaz can request schedules in the background.
  return [
    '--import',
    './e2e/server-images.ts',
    '--import',
    './e2e/cinema-listings.ts',
    ...additionalSources(file),
  ]
}

function additionalSources(file: string) {
  if (file === 'cinemark.e2e.ts') return ['--import', './e2e/cinemark.ts']
  if (file === 'cinema-stalled.e2e.ts')
    return ['--import', './e2e/cinema-stalled.ts']
  if (file === 'cinema-seats.e2e.ts')
    return ['--import', './e2e/cinema-seats.ts']
  if (file === 'services.e2e.ts') return ['--import', './e2e/trakt.ts']
  if (file === 'services-anilist.e2e.ts')
    return ['--import', './e2e/anilist.ts']
  if (file === 'kitsu.e2e.ts') return ['--import', './e2e/kitsu.ts']
  if (file === 'services-mal.e2e.ts') return ['--import', './e2e/mal.ts']
  if (file === 'webrtc-signaling.e2e.ts')
    return ['--import', './e2e/torrent-addons.ts']
  return [
    'flow-baselines.e2e.ts',
    'live.e2e.ts',
    'remotes.e2e.ts',
    'tv-page.e2e.ts',
    'cast-receiver.e2e.ts',
    'failure-reports.e2e.ts',
    'play-once.e2e.ts',
    'playback-benchmark.e2e.ts',
    'playback-start.e2e.ts',
    'playback-controls.e2e.ts',
    'playback-handoff.e2e.ts',
    'episode-comments.e2e.ts',
    'playback-recovery.e2e.ts',
    'playback-language.e2e.ts',
    'browser-torrent.e2e.ts',
    'playback-layout.e2e.ts',
    'subtitle-sync.e2e.ts',
    'subtitle-appearance.e2e.ts',
    'embedded-audio.e2e.ts',
    'original-video.e2e.ts',
    'drawn-picture.e2e.ts',
    'styled-subtitles.e2e.ts',
    'extension.e2e.ts',
    'sustained-playback.e2e.ts',
    'self-sufficient.e2e.ts',
    'ask-first.e2e.ts',
  ].includes(file)
    ? ['--import', './e2e/live-clock.ts']
    : []
}
