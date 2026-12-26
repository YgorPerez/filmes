// `db:pull` against the fake VPS (`fake-vps.ts`): the probe runs in a real
// bash on a VPS with a live database, and the transfer copies it where rsync
// would put it.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vite-plus/test'
import { runCommand } from './db-pull.ts'
import { fakeVps } from './fake-vps.ts'
import { tempFolder } from '../../packages/engine/test/temp-folder.ts'

const SCHEMA = 76297224
const ENV = { VPS_HOST: 'vps.example' }

const folder = () => tempFolder('db-pull')

/** A SQLite file stamped with `stamp`, holding `text`. */
function database(path: string, stamp: number, text: string) {
  const db = new DatabaseSync(path)
  db.exec(`CREATE TABLE t (x TEXT); INSERT INTO t VALUES ('${text}');`)
  db.exec(`PRAGMA user_version = ${stamp}`)
  db.close()
}

const textOf = (path: string) => {
  const db = new DatabaseSync(path, { readOnly: true })
  try {
    return (db.prepare('SELECT x FROM t').get() as { x: string }).x
  } finally {
    db.close()
  }
}

/** A fake VPS whose live database is `version`, stamped with `stamp`. */
function vpsWithLive(version: string, stamp: number) {
  const vps = fakeVps()
  mkdirSync(join(vps.paths.data, 'db'), { recursive: true })
  vps.seedLiveImage()
  database(join(vps.paths.data, 'db', `${version}.sqlite`), stamp, version)
  writeFileSync(join(vps.paths.folder, 'db-live'), `${version}\n`)
  return vps
}

function dbPull(
  argv: string[],
  vps: ReturnType<typeof fakeVps>,
  target: string,
  env: Record<string, string> = ENV,
) {
  const said: string[] = []
  runCommand({
    argv,
    env,
    connect: () => vps.vps,
    say: (line) => said.push(line),
    database: target,
    schema: SCHEMA,
    paths: vps.paths,
  })
  return said.join('\n')
}

describe('db:pull', () => {
  it("fetches the VPS's live database into the local path, over the old one", () => {
    const vps = vpsWithLive('20261205-120000', SCHEMA)
    const target = join(folder(), 'filmes.sqlite')
    database(target, 1, 'old')

    const said = dbPull([], vps, target)

    expect(textOf(target)).toBe('20261205-120000')
    expect(said).toContain('20261205-120000')
    expect(said).not.toContain('vps.example')
  })

  it('creates the local folder when it does not exist yet', () => {
    const vps = vpsWithLive('20261205-120000', SCHEMA)
    const target = join(folder(), 'new', 'filmes.sqlite')

    dbPull([], vps, target)

    expect(textOf(target)).toBe('20261205-120000')
  })
})

describe('db:pull safety checks and dry run', () => {
  it("refuses a live database of another schema than this engine's, and leaves the local one", () => {
    const vps = vpsWithLive('20261124-090000', 1234)
    const target = join(folder(), 'filmes.sqlite')
    database(target, 1, 'old')

    expect(() => dbPull([], vps, target)).toThrow(/schema 1234.*76297224/s)
    expect(textOf(target)).toBe('old')
  })

  it('refuses when the VPS has no live database', () => {
    const vps = fakeVps()
    const target = join(folder(), 'filmes.sqlite')

    expect(() => dbPull([], vps, target)).toThrow(/No database is live/)
    expect(existsSync(target)).toBe(false)
  })

  it('refuses while the local database has a write-ahead log with pages', () => {
    const vps = vpsWithLive('20261205-120000', SCHEMA)
    const target = join(folder(), 'filmes.sqlite')
    database(target, 1, 'old')
    writeFileSync(`${target}-wal`, 'pages')

    expect(() => dbPull([], vps, target)).toThrow(/-wal/)
    expect(textOf(target)).toBe('old')
  })

  it('a dry run checks the schema and says what it would fetch, without fetching', () => {
    const vps = vpsWithLive('20261205-120000', SCHEMA)
    const target = join(folder(), 'filmes.sqlite')

    const said = dbPull(['--dry-run'], vps, target)

    expect(said).toContain(target)
    expect(existsSync(target)).toBe(false)
  })

  it('names the missing variable, never a value', () => {
    const vps = vpsWithLive('20261205-120000', SCHEMA)
    const target = join(folder(), 'filmes.sqlite')

    expect(() => dbPull([], vps, target, {})).toThrow('VPS_HOST is missing.')
    expect(() => dbPull(['--now'], vps, target)).toThrow(/Usage/)
  })

  it('refuses a transfer that did not bring this schema', () => {
    const vps = vpsWithLive('20261205-120000', SCHEMA)
    const target = join(folder(), 'filmes.sqlite')
    const receive = vps.vps.receive
    vps.vps.receive = (from, to) => {
      receive(from, to)
      writeFileSync(to, readFileSync(to).fill(0, 60, 64))
    }

    expect(() => dbPull([], vps, target)).toThrow(/without schema/)
  })
})

it('keeps the local database when only the live WAL has the expected schema', () => {
  const vps = vpsWithLive('pending', 1)
  const target = join(folder(), 'local.sqlite')
  database(target, SCHEMA, 'local')
  const writer = new DatabaseSync(join(vps.paths.data, 'db/pending.sqlite'))
  try {
    writer.exec(`PRAGMA journal_mode=WAL; PRAGMA user_version=${SCHEMA}`)
    expect(() => dbPull([], vps, target)).toThrow(/WAL/)
    expect(textOf(target)).toBe('local')
  } finally {
    writer.close()
  }
})

// Without `fakeVps`, whose folders Windows cannot create: only there does the
// local `join` give other separators than the VPS's.
it('asks for the database by a path of the VPS, also from Windows', () => {
  const target = join(folder(), 'filmes.sqlite')
  const asked: string[] = []
  const refuse = () => {
    throw new Error('db:pull only reads')
  }

  runCommand({
    argv: [],
    env: ENV,
    connect: () => ({
      run: () => `20261205-120000 1024 ${SCHEMA}`,
      upload: refuse,
      send: refuse,
      receive: (from, to) => {
        asked.push(from)
        database(to, SCHEMA, 'pulled')
      },
    }),
    say: () => undefined,
    database: target,
    schema: SCHEMA,
  })

  expect(asked).toEqual(['/opt/filmes/data/db/20261205-120000.sqlite'])
})
