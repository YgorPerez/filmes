// Vitest global setup: the fixture every engine test starts from, built once.
//
// - the fixture's filmes-dados and the repo's `config/`, copied as they are
//   (English keys, ADR 0002), with `tests/fixture/config/` over it: the
//   files a fixture needs in place of the repo's (the groups of the
//   Escolha de grupo, whose real films the fixture's Catálogo lacks, #940);
// - the derived database, built from them by the engine's own `rebuild`
//   over `tests/fixture/catalogo` (#105);
// - `users.sqlite`, the same filmes-dados written through the sqlite
//   `DataStore` (#465), for the `sqlite` project of the suites;
// - the fixture's Casa let play (#2610), as each Casa that played before
//   the gate: in `users.sqlite` and in `filmes-users.sqlite`, the git
//   store's (the app's e2e servers run on it too).
//
// The result is cached in `node_modules/.cache/filmes-engine-fixture/<hash>`,
// where the hash covers everything that could change it: the fixture, the
// engine and the config. A run with nothing changed only
// hashes. Tests copy it per test (`fixture.ts`) and never write here.

import { createHash } from 'node:crypto'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs'
import { basename, join, relative, sep } from 'node:path'
import { Effect } from 'effect'
import { DatabaseSync } from 'node:sqlite'
import {
  DataStore,
  ENGINE_AUTHOR,
  makeEngine,
  playbackGate,
  rebuild,
} from '../src/index.ts'
import { FIXTURE_ENV, FIXTURE_TODAY, ROOT } from './paths.ts'

/** What the fixture is built from, relative to the repo root. */
const INPUTS = [
  'tests/fixture/catalogo',
  'tests/fixture/dados',
  'tests/fixture/gravacoes',
  'tests/fixture/config',
  'packages/engine/src',
  'config',
]

/** Not inputs: bytecode; `config/local.toml`, which is outside git, holds
 * a machine's real paths and must never reach a test; and the real batch of
 * Tags do modelo, which only `update` reads (a test writes its own). */
const SKIPPED = new Set(['__pycache__', 'local.toml', 'model-tags.jsonl'])

const CACHE = join(ROOT, 'node_modules', '.cache', 'filmes-engine-fixture')

/** Every file under `path` (or `path` itself), in a stable order. */
function files(path: string): string[] {
  if (!statSync(path).isDirectory()) return [path]
  return readdirSync(path, { withFileTypes: true })
    .filter((entry) => !SKIPPED.has(entry.name))
    .map((entry) => entry.name)
    .sort()
    .flatMap((name) => files(join(path, name)))
}

function inputsHash(): string {
  const hash = createHash('sha256')
  for (const input of INPUTS)
    for (const file of files(join(ROOT, input))) {
      hash.update(relative(ROOT, file))
      hash.update('\0')
      hash.update(readFileSync(file))
      hash.update('\0')
    }
  return hash.digest('hex').slice(0, 16)
}

/** The engine's `rebuild` over the fixture, into `database`, from the
 * filmes-dados and config already copied into `work`. */
async function buildDatabase(work: string, database: string): Promise<void> {
  const engine = makeEngine({
    FILMES_CONFIG: join(work, 'config'),
    FILMES_DADOS: join(work, 'data'),
    FILMES_CATALOGO: join(ROOT, 'tests/fixture/catalogo'),
    FILMES_BANCO: database,
    FILMES_HOJE: FIXTURE_TODAY,
    FILMES_LOCAL: join(work, 'no-local.toml'),
    FILMES_GRAVACOES: join(ROOT, 'tests/fixture/gravacoes'),
  })
  try {
    const outcome = await engine.run(rebuild)
    if (outcome.exitCode !== 0)
      throw new Error(
        `the engine could not build the fixture database: ${JSON.stringify(outcome.output)}`,
      )
  } finally {
    await engine.dispose()
  }
}

/** Every document of `data` into `usersDb`, through the sqlite store, in
 * one transaction. */
async function buildUsers(work: string, usersDb: string): Promise<void> {
  const data = join(work, 'data')
  const engine = makeEngine({
    FILMES_CONFIG: join(work, 'config'),
    FILMES_BANCO: join(work, 'filmes.sqlite'),
    FILMES_HOJE: FIXTURE_TODAY,
    FILMES_LOCAL: join(work, 'no-local.toml'),
    FILMES_DATA_STORE: 'sqlite',
    FILMES_USERS_DB: usersDb,
  })
  try {
    const load = Effect.gen(function* () {
      const store = yield* DataStore
      yield* store.transactionFiles(
        { author: ENGINE_AUTHOR, message: 'the fixture' },
        () =>
          Effect.forEach(
            files(data),
            (file) =>
              store.write(
                relative(data, file).split(sep).join('/'),
                readFileSync(file),
              ),
            { discard: true },
          ),
      )
    })
    const outcome = await engine.run(load)
    if (outcome.exitCode !== 0)
      throw new Error(
        `the engine could not load the fixture into users.sqlite: ${JSON.stringify(outcome.output)}`,
      )
  } finally {
    await engine.dispose()
  }
}

/** The fixture's Casa, let play in the users.sqlite of each store: the
 * engine opens (and migrates) the file, then the row goes in. */
async function letPlay(work: string, users: Record<string, string>) {
  const engine = makeEngine({
    FILMES_CONFIG: join(work, 'config'),
    FILMES_DADOS: join(work, 'data'),
    FILMES_BANCO: join(work, 'filmes.sqlite'),
    FILMES_HOJE: FIXTURE_TODAY,
    FILMES_LOCAL: join(work, 'no-local.toml'),
    ...users,
  })
  try {
    const outcome = await engine.run(playbackGate(PLAYING_HOUSEHOLD))
    if (outcome.exitCode !== 0)
      throw new Error(`users.sqlite: ${JSON.stringify(outcome.output)}`)
  } finally {
    await engine.dispose()
  }
  const path = users.FILMES_USERS_DB ?? join(work, 'filmes-users.sqlite')
  const db = new DatabaseSync(path)
  try {
    db.prepare('INSERT INTO household_playback VALUES (?, ?)').run(
      PLAYING_HOUSEHOLD,
      FIXTURE_TODAY,
    )
  } finally {
    db.close()
  }
}

const PLAYING_HOUSEHOLD = 'casa-do-bruno'

async function build(target: string): Promise<void> {
  mkdirSync(CACHE, { recursive: true })
  const work = mkdtempSync(join(CACHE, '.build-'))
  try {
    cpSync(join(ROOT, 'tests/fixture/dados'), join(work, 'data'), {
      recursive: true,
    })
    cpSync(join(ROOT, 'config'), join(work, 'config'), {
      recursive: true,
      filter: (path) => !SKIPPED.has(basename(path)),
    })
    cpSync(join(ROOT, 'tests/fixture/config'), join(work, 'config'), {
      recursive: true,
    })
    await buildDatabase(work, join(work, 'filmes.sqlite'))
    await buildUsers(work, join(work, 'users.sqlite'))
    await letPlay(work, {
      FILMES_DATA_STORE: 'sqlite',
      FILMES_USERS_DB: join(work, 'users.sqlite'),
    })
    await letPlay(work, {})
    renameSync(work, target)
  } catch (error) {
    rmSync(work, { recursive: true, force: true })
    // Another run built the same fixture first.
    if (!existsSync(target)) throw error
  }
}

export default async function setup(): Promise<void> {
  const target = join(CACHE, inputsHash())
  if (!existsSync(target)) await build(target)
  // Fixtures of older inputs.
  for (const entry of readdirSync(CACHE))
    if (!entry.startsWith('.') && join(CACHE, entry) !== target)
      rmSync(join(CACHE, entry), { recursive: true, force: true })
  // The workers start after this and inherit it.
  process.env[FIXTURE_ENV] = target
}
