// `pnpm db:pull`: fetches the database the VPS has live into this machine's
// database path (`FILMES_BANCO`, or `[paths] database` in the config's
// `local.toml`), to look at a Session with the data it ran on. From the
// repository root, with the access `db:publish` uses:
//
//   VPS_HOST=… [VPS_USER=root] [VPS_PORT=22] [VPS_SSH_KEY=…] \
//     pnpm db:pull [--config <config>] [--dry-run]
//
// It first asks the VPS which version is live and the schema stamped in it
// (`liveDatabaseProbe` in `deploy-plan.ts`), and refuses a schema other than
// this checkout's engine's (`SCHEMA_VERSION`): the engine would not open it.
// Then rsync brings only the pages that changed, compressed, with the local
// file as the basis; the new file replaces the old one at the end, so an
// interrupted pull leaves the old one whole and resumes when run again.
// `--dry-run` asks and checks, and fetches nothing. The output names the
// version and the local path, never the host or the key.
//
// Runs on plain `node`, which reads TypeScript by itself: only syntax it
// strips.

import { closeSync, mkdirSync, openSync, readSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { databasePath, makeEngine, SCHEMA_VERSION } from '@filmes/engine'
import { REPO } from './db-build.ts'
import { liveDatabaseProbe, type VpsPaths, vpsPaths } from './deploy-plan.ts'
import { keyFile } from './ssh-key.ts'
import { type Target, type Vps, overSsh, targetFrom } from './vps.ts'

const USAGE =
  'Usage: VPS_HOST=… [VPS_USER=root] [VPS_PORT=22] [VPS_SSH_KEY=…] pnpm db:pull [--config <config>] [--dry-run]'

/** Where the SQLite header keeps `PRAGMA user_version`. */
const STAMP_OFFSET = 60

/** The schema stamped in a local SQLite file's header. */
function stampOf(file: string) {
  const bytes = Buffer.alloc(4)
  const fd = openSync(file, 'r')
  try {
    readSync(fd, bytes, 0, 4, STAMP_OFFSET)
  } finally {
    closeSync(fd)
  }
  return bytes.readUInt32BE(0)
}

const sizeOf = (path: string) => {
  try {
    return statSync(path).size
  } catch {
    return 0
  }
}

/** The live database, from the probe's line: `<version> <size> <stamp>`. */
function parseProbe(line: string) {
  const [version, size, stamp] = line.trim().split(' ')
  if (!version || !/^\d+$/.test(size ?? '') || !/^\d+$/.test(stamp ?? ''))
    throw new Error(`The VPS answered the probe with "${line.trim()}".`)
  return { version, size: Number(size), stamp: Number(stamp) }
}

const gigabytes = (bytes: number) =>
  `${(bytes / 1024 ** 3).toFixed(1).replace('.', ',')} GB`

/** Asks the VPS for its live database, and refuses one this engine's
 * schema cannot open. */
function liveDatabase(vps: Vps, schema: number, paths: VpsPaths) {
  const live = parseProbe(vps.run(liveDatabaseProbe(paths)))
  if (live.stamp !== schema)
    throw new Error(
      `The VPS's live database ${live.version} has schema ${live.stamp}, and this checkout's engine expects ${schema}: pull from a checkout of the code that is live, or publish a database of this schema (pnpm db:publish --build).`,
    )
  return live
}

/** Pulls the VPS's live database into `database`, or, on a dry run, only
 * says what it would fetch. Whatever stops it throws, with a message for
 * the terminal. */
export function runCommand({
  argv,
  env,
  connect,
  say,
  database,
  schema,
  paths = vpsPaths(),
}: {
  argv: readonly string[]
  env: Record<string, string | undefined>
  connect: (target: Target) => Vps
  say: (line: string) => void
  /** The local database path, absolute. */
  database: string
  /** The schema this checkout's engine opens (`SCHEMA_VERSION`). */
  schema: number
  paths?: VpsPaths
}) {
  const { dryRun } = parseCommand(argv)
  const target = targetFrom(env)
  if (typeof target === 'string') throw new Error(target)
  const vps = connect(target)
  const live = liveDatabase(vps, schema, paths)
  say(
    `The live database is ${live.version} (${gigabytes(live.size)}, schema ${live.stamp}); it goes to ${database}.`,
  )
  if (sizeOf(`${database}-wal`) > 0)
    throw new Error(
      `${database}-wal has pages the database does not: close whatever has it open, then pull.`,
    )
  if (dryRun) return
  mkdirSync(dirname(database), { recursive: true })
  vps.receive(join(paths.data, 'db', `${live.version}.sqlite`), database)
  if (stampOf(database) !== schema)
    throw new Error(
      `${database} came down without schema ${schema}: run it again.`,
    )
  say(`Database ${live.version} pulled.`)
}

/** The command line: only `--dry-run`, and `--config` for `main`. */
function parseCommand(argv: readonly string[]) {
  try {
    const { values } = parseArgs({
      args: [...argv],
      options: {
        'dry-run': { type: 'boolean' },
        config: { type: 'string' },
      },
    })
    return { dryRun: values['dry-run'] ?? false, config: values.config }
  } catch {
    throw new Error(USAGE)
  }
}

/** This machine's database path, as the engine resolves it. */
async function localDatabase(
  env: Record<string, string | undefined>,
  config: string,
) {
  const engine = makeEngine({ ...env, FILMES_CONFIG: config })
  try {
    const outcome = await engine.run(databasePath)
    if (outcome.exitCode !== 0) throw new Error(outcome.output.error.message)
    return resolve(outcome.output)
  } finally {
    await engine.dispose()
  }
}

if (import.meta.main) {
  try {
    const argv = process.argv.slice(2)
    const { config } = parseCommand(argv)
    const here = process.env.INIT_CWD ?? process.cwd()
    runCommand({
      argv,
      env: process.env,
      connect: (target) => overSsh({ ...target, key: keyFile(target.key) }),
      say: (line) => console.log(`[db] ${line}`),
      database: await localDatabase(
        process.env,
        resolve(here, config ?? join(REPO, 'config')),
      ),
      schema: SCHEMA_VERSION,
    })
  } catch (error) {
    console.error(
      `[db] ${error instanceof Error ? error.message : String(error)}`,
    )
    process.exitCode = 1
  }
}
