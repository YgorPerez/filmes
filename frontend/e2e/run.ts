// What one e2e run starts, and how it ends (#2886). Playwright's main
// process calls the default export once, before the workers: it builds the
// app, starts the stand-in Google and answers `serverFor`. It alone starts
// and stops the files' servers, so two workers that need one file's get the
// same. A server stays up while a worker is on its file; past one server per
// worker, the one idle for longest is stopped, and its file's copy stays for
// the next time. Each process it starts holds a standard input from it and
// ends when that closes (`end-with-parent.ts`), so nothing outlives the run.

import { spawn, type ChildProcess } from 'node:child_process'
import { generateKeyPairSync } from 'node:crypto'
import { once } from 'node:events'
import { cpSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import type { FullConfig } from '@playwright/test'
import buildEngineFixture from '../../packages/engine/test/global-setup.ts'
import { makeEngine, refreshReleases } from '../../packages/engine/src/index.ts'
import { FIXTURE_ENV, FIXTURE_TODAY } from '../../packages/engine/test/paths.ts'
import endWithRunner from '../../scripts/end-with-runner.ts'
import { machineTurn } from '../../scripts/machine-turn.ts'
import { serverRequest } from './server-request.ts'
import {
  E2E_FILES,
  FIXTURE,
  FIXTURE_READ,
  GOOGLE_PORT,
  appEnv,
  preload,
  serverOf,
} from './servers.ts'

const FRONTEND = join(import.meta.dirname, '..')
const START_MS = 60_000
/** Past the server's own 7 s (`server/process-exit.ts`). */
const STOP_MS = 10_000
/** What the machine has, in all, for each run at once: the app's build, and
 * then a server and a Chrome per worker. */
const GIGABYTES_PER_RUN = 13

const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/** The copies of runs that were killed before they could delete them. */
function sweep() {
  for (const name of readdirSync(tmpdir())) {
    const pid = /^e2e-run-(\d+)-/u.exec(name)?.[1]
    if (pid && !alive(Number(pid)))
      rmSync(join(tmpdir(), name), { recursive: true, force: true })
  }
}

/** Reads the Lançamentos into the fixture's copy at `folder`, from the
 * recordings, as the app does each day. */
async function readReleases(folder: string) {
  const engine = makeEngine(
    {
      FILMES_CONFIG: join(folder, 'config'),
      FILMES_DADOS: join(folder, 'data'),
      FILMES_BANCO: join(folder, 'filmes.sqlite'),
      FILMES_LOCAL: join(folder, 'no-local.toml'),
      FILMES_HOJE: FIXTURE_TODAY,
      FILMES_TMDB_CHAVE: 'e2e',
      FILMES_GRAVACOES: join(FRONTEND, '../tests/fixture/gravacoes'),
    },
    { nightly: false },
  )
  try {
    const read = await engine.run(refreshReleases)
    if (read.exitCode !== 0 || !read.output)
      throw new Error('the Lançamentos of the fixture were not read')
  } finally {
    await engine.dispose()
  }
}

/** The engine's fixture, built once, and this run's folder for the files'
 * copies of it (the app may write the sources' cache next to the
 * database). The workers inherit the variables. */
export async function prepareRun() {
  await buildEngineFixture()
  sweep()
  const folder = mkdtempSync(join(tmpdir(), `e2e-run-${process.pid}-`))
  process.env.E2E_SERVERS = folder
  // As the process ends: a server still writes here until it is stopped.
  process.on('exit', () => rmSync(folder, { recursive: true, force: true }))
  for (const copy of [FIXTURE, FIXTURE_READ])
    cpSync(process.env[FIXTURE_ENV]!, join(folder, copy), { recursive: true })
  await readReleases(join(folder, FIXTURE_READ))
  // A throwaway VAPID key for this run, in the format of `prepare-vps.sh`
  // (base64 PKCS#8 P-256): with it the servers say the avisos are on, as in
  // production. Every endpoint the e2e stores is on the stand-in Google
  // (`localPushEndpoint`), so a push never leaves the machine.
  process.env.E2E_VAPID_KEY ??= generateKeyPairSync('ec', {
    namedCurve: 'P-256',
  })
    .privateKey.export({ format: 'der', type: 'pkcs8' })
    .toString('base64')
}

/** With `E2E_BUILT`, the build is already there (CI builds in a step of its
 * own, #1192). */
async function buildApp() {
  if (process.env.E2E_BUILT) return
  const build = spawn(process.execPath, ['e2e/build-app.ts'], {
    cwd: FRONTEND,
    stdio: ['pipe', 'inherit', 'inherit'],
    // On Windows an attached child dies in the same instant as this process,
    // before it can end the build under it.
    detached: process.platform === 'win32',
  })
  const [code] = await once(build, 'exit')
  if (code !== 0) throw new Error('pnpm build failed')
}

interface Started {
  readonly process: ChildProcess
  readonly ready: Promise<void>
}

/** Starts a Node process that ends with this one, `ready` once `url`
 * answers 200 with what `isReady` takes. */
function start(
  name: string,
  args: readonly string[],
  env: Readonly<Record<string, string>>,
  url: string,
  isReady: (body: string) => boolean = () => true,
): Started {
  // With either, the app skips the graceful stop it has in production.
  const { CI: _ci, TEST: _test, ...inherited } = process.env
  const child = spawn(
    process.execPath,
    ['--import', './e2e/end-with-parent.ts', ...args],
    {
      cwd: FRONTEND,
      env: { ...inherited, ...env },
      stdio: ['pipe', 'ignore', 'pipe'],
    },
  )
  child.stdin.on('error', () => {})
  let said = ''
  child.stderr.on('data', (data: Buffer) => {
    said = (said + String(data)).slice(-4000)
    process.stderr.write(`[${name}] ${String(data)}`)
  })
  const answers = async () => {
    const response = await fetch(url).catch(() => null)
    return response?.ok === true && isReady(await response.text())
  }
  const wait = async () => {
    const until = Date.now() + START_MS
    while (!(await answers())) {
      if (child.exitCode !== null || child.signalCode !== null)
        throw new Error(`the server of ${name} ended: ${said}`)
      if (Date.now() > until)
        throw new Error(`the server of ${name} did not start: ${said}`)
      await sleep(50)
    }
  }
  const ready = wait()
  // Whoever asks for it sees the failure.
  ready.catch(() => {})
  return { process: child, ready }
}

const ended = ({ exitCode, signalCode }: ChildProcess) =>
  exitCode !== null || signalCode !== null

async function stop({ process: child }: Started, signal: NodeJS.Signals) {
  if (ended(child)) return
  // What it says of its own end is no trouble of the run.
  child.stderr?.removeAllListeners('data').resume()
  const exit = once(child, 'exit')
  child.kill(signal)
  const late = setTimeout(() => child.kill('SIGKILL'), STOP_MS)
  await exit
  clearTimeout(late)
}

/** Starts the server of `file`, ready once warm (`/saude`): no test shares
 * the processor with its warm-up. */
const startFile = (file: string) =>
  start(
    file,
    [
      ...preload(file),
      file === 'lab-finder.e2e.ts' && process.env.FILMES_PAIR_OUTPUT
        ? join(process.env.FILMES_PAIR_OUTPUT, 'server/index.mjs')
        : '.output/server/index.mjs',
    ],
    appEnv(file),
    `${serverOf(file).origin}/saude`,
    (body) => !body.includes('aquecendo'),
  )

/** The files' servers of a run, `limit` at most, one per worker. */
function fileServers(limit: number) {
  /** The file each worker is on, by its place among the workers: one that
   * restarts takes the place of the one before. */
  const files = new Map<number, string>()
  /** The servers up, the one asked for last at the end. */
  const running = new Map<string, Promise<Started>>()
  const stopping = new Map<string, Promise<void>>()

  function stopIdle() {
    const used = new Set(files.values())
    for (const [file, server] of running) {
      if (running.size <= limit) return
      if (used.has(file)) continue
      running.delete(file)
      stopping.set(
        file,
        server.then((started) => stop(started, 'SIGTERM')),
      )
    }
  }

  return {
    /** The server of `file` for the worker at `place`, once it answers. */
    async give(file: string, place: number) {
      files.set(place, file)
      const server =
        running.get(file) ??
        // The one before still holds the port and the databases.
        Promise.resolve(stopping.get(file)).then(() => startFile(file))
      running.delete(file)
      running.set(file, server)
      stopIdle()
      const started = await server
      await started.ready
      if (ended(started.process))
        throw new Error(`the server of ${file} ended during the run`)
      return serverOf(file).origin
    },
    /** All of them, at the end: the copies go too, so no graceful stop. */
    async stop() {
      const up = await Promise.all(running.values())
      await Promise.all([
        ...stopping.values(),
        ...up.map((started) => stop(started, 'SIGKILL')),
      ])
    },
  }
}

/** The app server of an e2e file, started if it is not up, for the worker
 * at `place`: asks the main process, and gives the server's origin. */
export async function serverFor(path: string, place: number) {
  const query = new URLSearchParams({
    file: basename(path),
    place: String(place),
  })
  const response = await fetch(`${process.env.E2E_RUN}?${query}`)
  const text = await response.text()
  if (!response.ok) throw new Error(text)
  return text
}

/** Playwright's global setup; the function it gives is the teardown. */
export default async function run(config: FullConfig) {
  endWithRunner()
  const release = await machineTurn('e2e', GIGABYTES_PER_RUN)
  await prepareRun()
  await buildApp()
  const google = start(
    'google',
    ['e2e/fake-google.ts'],
    { PORT: String(GOOGLE_PORT) },
    `http://localhost:${GOOGLE_PORT}/`,
  )
  await google.ready
  const servers = fileServers(config.workers)
  const desk = createServer((request, response) => {
    serverRequest(
      request.url ?? '/',
      E2E_FILES,
      config.workers,
      (file, place) => servers.give(file, place),
    ).then(
      ({ status, body }) => response.writeHead(status).end(body),
      (error: unknown) => response.writeHead(500).end(String(error)),
    )
  }).listen(0, '127.0.0.1')
  await once(desk, 'listening')
  const { port } = desk.address() as AddressInfo
  process.env.E2E_RUN = `http://127.0.0.1:${port}/`
  return async () => {
    desk.close()
    desk.closeAllConnections()
    await Promise.all([servers.stop(), stop(google, 'SIGKILL')])
    release()
  }
}
