// `db:publish` against the fake VPS (`fake-vps.ts`): the same plan that goes
// over SSH, run in a bash with a fake docker, on a VPS that already serves
// temestudo and has filmes' app live.
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { SCHEMA_VERSION } from '@filmes/engine'
import { describe, expect, it, onTestFinished } from 'vite-plus/test'
import {
  FIXTURE_TODAY,
  ROOT,
  useFixture,
  type Fixture,
} from '../../packages/engine/test/fixture.ts'
import type { Runner } from './db-build.ts'
import { runCommand } from './db-publish.ts'
import { fakeFrontend, fakeVps, NEIGHBOUR_CONTAINERS } from './fake-vps.ts'
import { type Vps, publish } from './vps.ts'
import { tempFolder } from '../../packages/engine/test/temp-folder.ts'

const SHA_1 = 'aaaaaaa'
const SHA_2 = 'bbbbbbb'
const DATE = new Date('2026-11-24T15:30:00Z')

/** `pnpm db:publish <argv>` with the `VPS_*` of `env`, on the VPS `connect`
 * gives; returns what it printed. */
function dbPublish(
  argv: string[],
  {
    env = {},
    connect = () => {
      throw new Error('This run should not reach the VPS.')
    },
    say = () => {},
    here = '/',
    paths,
  }: {
    env?: Record<string, string>
    connect?: Parameters<typeof runCommand>[0]['connect']
    say?: (line: string) => void
    here?: string
    paths?: Parameters<typeof runCommand>[0]['paths']
  } = {},
) {
  const printed: string[] = []
  runCommand({
    argv,
    env,
    connect,
    print: (text) => printed.push(text),
    say,
    here,
    date: DATE,
    paths,
  })
  return printed.join('\n')
}

/** A local database file: the SQLite header, then what tells it apart. */
function aDatabase(content: string, header = 'SQLite format 3\0') {
  const folder = tempFolder('db-publish')
  const file = join(folder, 'filmes.sqlite')
  writeFileSync(file, `${header}${content}`)
  return file
}

function aVps({ appLive = true } = {}) {
  const vps = fakeVps()
  const log: string[] = []
  const say = (line: string) => log.push(line)
  const neighbourBefore = vps.neighbour()
  const deploy = (sha: string) => {
    const frontend = fakeFrontend(sha)
    vps.push(sha, frontend)
    publish({ frontend, sha, vps: vps.vps, paths: vps.paths, say })
  }
  if (appLive) deploy(SHA_1)
  vps.calls()
  log.length = 0
  const follow = (argv: string[], through: Vps = vps.vps) =>
    void dbPublish(argv, {
      env: { VPS_HOST: 'vps.test' },
      connect: () => through,
      say,
      paths: vps.paths,
    })
  const db = join(vps.paths.data, 'db')
  return {
    ...vps,
    log,
    neighbourBefore,
    deploy,
    publishDatabase: (
      file: string,
      version: string,
      through?: Vps,
      sha?: string,
    ) =>
      follow(
        [file, '--version', version, ...(sha ? ['--sha', sha] : [])],
        through,
      ),
    rollbackDatabase: (version?: string) =>
      follow(version ? ['--rollback', version] : ['--rollback']),
    /** What `db/` holds, by name. */
    versions: () => readdirSync(db).sort(),
    db,
    /** The database the live app opens, the markers and the app's image. */
    live: () => {
      const app = vps.container('filmes-app')
      return {
        database: vps
          .variables('filmes-app')
          .filter((v) => v.startsWith('FILMES_DATABASE=')),
        dbLive: vps.read(join(vps.paths.folder, 'db-live')),
        dbPrevious: vps.read(join(vps.paths.folder, 'db-previous')),
        image: app?.image,
        port: app?.port,
      }
    },
  }
}

const opens = (version: string) => [
  `FILMES_DATABASE=/data/db/${version}.sqlite`,
]

/** The VPS tests run the plan in a bash, which Windows lacks. */
const NO_BASH = process.platform === 'win32'

describe.skipIf(NO_BASH)('db:publish on the VPS', () => {
  it('uploads the version, swaps the live image onto it on the other port, and keeps the app SHA', () => {
    const vps = aVps()
    const file = aDatabase('v1')

    vps.publishDatabase(file, 'v1')

    expect(vps.live()).toEqual({
      database: opens('v1'),
      dbLive: 'v1\n',
      dbPrevious: null,
      image: `filmes-app:sha-${SHA_1}`,
      port: '3092',
    })
    expect(vps.read(join(vps.db, 'v1.sqlite'))).toBe('SQLite format 3\0v1')
    expect(vps.versions()).toEqual(['v1.sqlite'])
    expect(vps.read(join(vps.paths.folder, 'live'))).toBe(`${SHA_1}\n`)
    expect(vps.read(join(vps.paths.folder, 'previous'))).toBeNull()
    expect(vps.images()).toContain(`filmes-app:sha-${SHA_1}`)
    const calls = vps.calls()
    expect(calls).toContain(`send ${file} ${join(vps.db, 'v1.sqlite.part')}`)
    expect(calls).toContain(`chown 1000:1000 ${join(vps.db, 'v1.sqlite.part')}`)
    expect(vps.log.join('\n')).toContain(
      'App sha-aaaaaaa live on port 3092, with the database v1, for finder.temestudo.cloud.',
    )
  })

  it('the log times the upload, the install, the swap and the retention', () => {
    const vps = aVps()

    vps.publishDatabase(aDatabase('v1'), 'v1')

    const times = vps.log.filter((l) => /took|Total/.test(l))
    expect(times.map((l) => l.replace(/[\d.]+ s/, 'N s'))).toEqual([
      'Upload took N s.',
      'Install took N s.',
      'Swap took N s.',
      'Retention took N s.',
      'Total: N s.',
    ])
  })
})

describe.skipIf(NO_BASH)('db:publish on the VPS keeps two versions', () => {
  it('keeps the live version and the previous one, and deletes the older ones', () => {
    const vps = aVps()
    vps.publishDatabase(aDatabase('v1'), 'v1')
    writeFileSync(join(vps.db, 'v1.sqlite-wal'), '')
    vps.publishDatabase(aDatabase('v2'), 'v2')

    vps.publishDatabase(aDatabase('v3'), 'v3')

    expect(vps.versions()).toEqual(['v2.sqlite', 'v3.sqlite'])
    expect(vps.live()).toMatchObject({
      database: opens('v3'),
      dbLive: 'v3\n',
      dbPrevious: 'v2\n',
    })
    expect(vps.log.join('\n')).toMatch(
      /^Deleted db\/v1\.sqlite\.\nDeleted db\/v1\.sqlite-wal\.$/m,
    )
  })

  it('keeps the -wal and -shm of the live version and the previous one: a rollback opens the file with them', () => {
    const vps = aVps()
    vps.publishDatabase(aDatabase('v1'), 'v1')
    for (const companion of ['-wal', '-shm'])
      writeFileSync(join(vps.db, `v1.sqlite${companion}`), 'pages')
    vps.publishDatabase(aDatabase('v2'), 'v2')
    for (const companion of ['-wal', '-shm'])
      writeFileSync(join(vps.db, `v2.sqlite${companion}`), 'pages')

    vps.rollbackDatabase()

    expect(readdirSync(vps.db).sort()).toEqual([
      'v1.sqlite',
      'v1.sqlite-shm',
      'v1.sqlite-wal',
      'v2.sqlite',
      'v2.sqlite-shm',
      'v2.sqlite-wal',
    ])
    expect(vps.live()).toMatchObject({ database: opens('v1'), dbLive: 'v1\n' })
  })

  it('deletes the part an interrupted upload of another version left behind', () => {
    const vps = aVps()
    vps.publishDatabase(aDatabase('v1'), 'v1')
    writeFileSync(join(vps.db, 'lost.sqlite.part'), 'SQLite format 3\0half')

    vps.publishDatabase(aDatabase('v2'), 'v2')

    expect(vps.versions()).toEqual(['v1.sqlite', 'v2.sqlite'])
  })
})

describe.skipIf(NO_BASH)('db:publish on the VPS beside the rest', () => {
  it("leaves auth.sqlite, the sources' cache and the neighbours alone", () => {
    const vps = aVps()
    writeFileSync(join(vps.paths.data, 'auth.sqlite'), 'logins')
    writeFileSync(join(vps.paths.data, 'cache.sqlite'), 'answers')

    vps.publishDatabase(aDatabase('v1'), 'v1')
    vps.publishDatabase(aDatabase('v2'), 'v2')
    vps.publishDatabase(aDatabase('v3'), 'v3')
    vps.rollbackDatabase()

    expect(vps.read(join(vps.paths.data, 'auth.sqlite'))).toBe('logins')
    expect(vps.read(join(vps.paths.data, 'cache.sqlite'))).toBe('answers')
    expect(vps.neighbour()).toEqual(vps.neighbourBefore)
    for (const [name, image, port] of NEIGHBOUR_CONTAINERS)
      expect(vps.container(name)).toEqual({
        image,
        port,
        volume: '',
        running: true,
      })
  })

  it('an app deploy after it keeps the live database', () => {
    const vps = aVps()
    vps.publishDatabase(aDatabase('v1'), 'v1')

    vps.deploy(SHA_2)

    expect(vps.live()).toMatchObject({
      database: opens('v1'),
      dbLive: 'v1\n',
      image: `filmes-app:sha-${SHA_2}`,
    })
  })
})

describe.skipIf(NO_BASH)('db:publish --rollback on the VPS', () => {
  it('rolling back without a version swaps to the previous one, and twice comes back', () => {
    const vps = aVps()
    vps.publishDatabase(aDatabase('v1'), 'v1')
    vps.publishDatabase(aDatabase('v2'), 'v2')

    vps.rollbackDatabase()

    expect(vps.live()).toEqual({
      database: opens('v1'),
      dbLive: 'v1\n',
      dbPrevious: 'v2\n',
      image: `filmes-app:sha-${SHA_1}`,
      port: '3092',
    })
    expect(vps.log.join('\n')).toContain(
      'App sha-aaaaaaa live on port 3092, with the database v1, for finder.temestudo.cloud.',
    )

    vps.rollbackDatabase()

    expect(vps.live()).toMatchObject({ database: opens('v2'), dbLive: 'v2\n' })
  })

  it('rolling back to a version asked for swaps to it', () => {
    const vps = aVps()
    vps.publishDatabase(aDatabase('v1'), 'v1')
    vps.publishDatabase(aDatabase('v2'), 'v2')

    vps.rollbackDatabase('v1')

    expect(vps.live()).toMatchObject({ database: opens('v1'), dbLive: 'v1\n' })
  })

  it('rolling back to a version the VPS did not keep leaves what is live alone', () => {
    const vps = aVps()
    vps.publishDatabase(aDatabase('v1'), 'v1')
    const before = vps.live()

    expect(() => vps.rollbackDatabase('v0')).toThrow(
      'The VPS does not have the database v0.',
    )
    expect(vps.live()).toEqual(before)
  })

  it('rolling back with no previous database asks for the version', () => {
    const vps = aVps()
    vps.publishDatabase(aDatabase('v1'), 'v1')

    expect(() => vps.rollbackDatabase()).toThrow(
      'The VPS kept no previous database: give the version.',
    )
  })
})

describe.skipIf(NO_BASH)('db:publish on the VPS when the swap fails', () => {
  it('a new container that does not answer goes; the old database stays live and the upload waits for the next retention', () => {
    const vps = aVps()
    vps.publishDatabase(aDatabase('v1'), 'v1')
    const before = vps.live()
    vps.breakWith('app-does-not-answer')

    expect(() => vps.publishDatabase(aDatabase('v2'), 'v2')).toThrow(
      /The new app did not answer on \/saude at port 3091/,
    )
    expect(vps.live()).toEqual(before)
    expect(vps.versions()).toEqual(['v1.sqlite', 'v2.sqlite'])
    expect(vps.containers()).not.toContain('filmes-app-next')
  })

  it('a deploy of code of another schema than the live database is refused at once, and what was live stays', () => {
    const vps = aVps()
    vps.publishDatabase(aDatabase('v1'), 'v1')
    const before = vps.live()
    vps.calls()
    vps.breakWith('schema-does-not-match')

    expect(() => vps.deploy(SHA_2)).toThrow(
      `The image sha-${SHA_2} was built for another schema than the database v1; what was live stays. Build and publish its database: pnpm db:publish --build --sha ${SHA_2}.`,
    )
    expect(vps.live()).toEqual(before)
    expect(vps.containers()).not.toContain('filmes-app-next')
    // Refused on the first answer, not after the tries of an app that is
    // not up.
    expect(vps.calls().filter((c) => c.startsWith('curl'))).toHaveLength(1)
  })

  it('a deploy waits while the new app warms up, and Nginx only moves over after ok', () => {
    const vps = aVps()
    vps.publishDatabase(aDatabase('v1'), 'v1')
    vps.calls()
    vps.breakWith('app-warming')

    vps.deploy(SHA_2)

    expect(vps.live()).toMatchObject({ image: `filmes-app:sha-${SHA_2}` })
    const calls = vps.calls()
    // The app's probes, not the deploy's check of Prowlarr.
    const probes = calls.filter(
      (c) => c.startsWith('curl') && c.endsWith('/saude'),
    )
    expect(probes).toHaveLength(4)
    const lastProbe = calls.lastIndexOf(probes.at(-1) ?? '')
    expect(calls.indexOf('systemctl reload nginx')).toBeGreaterThan(lastProbe)
  })

  it('with --sha, the database goes live with the image a refused deploy left', () => {
    const vps = aVps()
    vps.publishDatabase(aDatabase('v1'), 'v1')
    vps.breakWith('schema-does-not-match')
    expect(() => vps.deploy(SHA_2)).toThrow(/another schema/)
    // The new database is the schema of the new image.
    vps.heal('schema-does-not-match')

    vps.publishDatabase(aDatabase('v2'), 'v2', undefined, SHA_2)

    expect(vps.live()).toMatchObject({
      database: opens('v2'),
      dbLive: 'v2\n',
      image: `filmes-app:sha-${SHA_2}`,
    })
  })
})

describe.skipIf(NO_BASH)(
  'db:publish on the VPS stops before the upload',
  () => {
    it('with --sha of an image the VPS does not have, stops before the upload', () => {
      const vps = aVps()

      expect(() =>
        vps.publishDatabase(aDatabase('v1'), 'v1', undefined, 'ccccccc'),
      ).toThrow('The VPS does not have the image filmes-app:sha-ccccccc')
      expect(vps.calls().filter((c) => c.startsWith('send'))).toEqual([])
    })

    it('with no app live, stops before the upload', () => {
      const vps = aVps({ appLive: false })

      expect(() => vps.publishDatabase(aDatabase('v1'), 'v1')).toThrow(
        'No app is live on the VPS: publish the app first',
      )
      expect(vps.calls().filter((c) => c.startsWith('send'))).toEqual([])
    })

    it('a version the VPS already has stops before the upload', () => {
      const vps = aVps()
      vps.publishDatabase(aDatabase('v1'), 'v1')
      vps.calls()

      expect(() => vps.publishDatabase(aDatabase('other'), 'v1')).toThrow(
        'The VPS already has the database v1.',
      )
      expect(vps.calls().filter((c) => c.startsWith('send'))).toEqual([])
      expect(vps.read(join(vps.db, 'v1.sqlite'))).toBe('SQLite format 3\0v1')
    })

    it('stops before the upload when the disk would keep less than 1 GB free', () => {
      const vps = aVps()
      const file = aDatabase('v1')
      const size = 'SQLite format 3\0v1'.length
      vps.freeBytes(1024 ** 3 + size - 1)

      expect(() => vps.publishDatabase(file, 'v1')).toThrow(
        /The VPS has \d+ bytes free in .*db; the database needs \d+, with 1 GB left/,
      )
      expect(vps.calls().filter((c) => c.startsWith('send'))).toEqual([])
    })
  },
)

describe.skipIf(NO_BASH)('db:publish on the VPS with a broken upload', () => {
  it('the part an interrupted upload of the same version left counts as already there', () => {
    const vps = aVps()
    const file = aDatabase('v1')
    const size = 'SQLite format 3\0v1'.length
    writeFileSync(join(vps.db, 'v1.sqlite.part'), 'SQLite format 3\0')
    vps.freeBytes(1024 ** 3 + size - 'SQLite format 3\0'.length)

    vps.publishDatabase(file, 'v1')

    expect(vps.live()).toMatchObject({ dbLive: 'v1\n' })
  })

  it('an upload that arrives without the SQLite header or the size stays as a part, and nothing swaps', () => {
    const vps = aVps()
    vps.publishDatabase(aDatabase('v1'), 'v1')
    const before = vps.live()
    const broken = {
      ...vps.vps,
      send: (_: string, to: string) => writeFileSync(to, 'garbage'),
    }

    expect(() => vps.publishDatabase(aDatabase('v2'), 'v2', broken)).toThrow(
      'The upload of v2 is not a SQLite database',
    )
    expect(vps.live()).toEqual(before)
    expect(vps.versions()).toEqual(['v1.sqlite', 'v2.sqlite.part'])
  })

  it('a version that could break out of the script stops before the VPS', () => {
    const vps = aVps()

    expect(() => vps.publishDatabase(aDatabase('x'), 'v1; rm -rf /')).toThrow(
      'is not a database version',
    )
    expect(() => vps.rollbackDatabase('../auth')).toThrow(
      'is not a database version',
    )
    expect(vps.calls()).toEqual([])
  })
})

describe('the local database', () => {
  const dryRun = (file: string) => dbPublish([file, '--dry-run'])

  it('a file that is not a SQLite database stops the publish', () => {
    expect(() => dryRun(aDatabase('x', 'not a database..'))).toThrow(
      'is not a SQLite database',
    )
  })

  it('a missing file, or a folder, stops the publish', () => {
    expect(() => dryRun('/nowhere/filmes.sqlite')).toThrow('does not exist')
    expect(() => dryRun(tmpdir())).toThrow('is not a file')
  })

  it('a -wal or a -journal with pages beside it stops the publish', () => {
    const file = aDatabase('x')
    writeFileSync(`${file}-wal`, '')
    expect(() => dryRun(file)).not.toThrow()
    writeFileSync(`${file}-wal`, 'pages')
    expect(() => dryRun(file)).toThrow(/-wal has pages the database does not/)
    writeFileSync(`${file}-wal`, '')
    writeFileSync(`${file}-journal`, 'pages')
    expect(() => dryRun(file)).toThrow(/-journal has pages/)
  })
})

describe('the dry run', () => {
  it('prints each step with what it sends and its script, on the real paths, without the VPS', () => {
    const file = aDatabase('x')

    const text = dbPublish([file, '--version', 'v1', '--dry-run'])

    expect(text.match(/^## .*/gm)).toEqual([
      '## Upload',
      '## Install',
      '## Swap',
      '## Retention',
    ])
    expect(text).toContain(
      `# Then sends ${file} to /opt/filmes/data/db/v1.sqlite.part.`,
    )
    expect(text).toContain('FILMES_DATABASE=/data/db/$DB.sqlite')
  })

  it('a relative path is from the caller, and the version defaults to the UTC time', () => {
    const file = aDatabase('x')

    const text = dbPublish(['--dry-run', 'filmes.sqlite'], {
      here: join(file, '..'),
    })

    expect(text).toContain(
      `# Then sends ${file} to /opt/filmes/data/db/20261124-153000.sqlite.part.`,
    )
  })

  it('prints the rollback as one swap, to the previous version or the one asked for', () => {
    const previous = dbPublish(['--rollback', '--dry-run'])
    const asked = dbPublish(['--dry-run', '--rollback', 'v1'])

    expect(previous.match(/^## .*/gm)).toEqual(['## Swap'])
    expect(previous).toContain('DB=$(cat db-previous')
    expect(asked).toContain('DB=v1\n')
  })
})

describe('the command line', () => {
  it('goes to the VPS of the VPS_* variables', () => {
    const vps = fakeVps()
    const targets: unknown[] = []

    expect(() =>
      dbPublish(['--rollback'], {
        env: { VPS_HOST: 'vps.test', VPS_PORT: '2222' },
        connect: (target) => {
          targets.push(target)
          return vps.vps
        },
        paths: vps.paths,
      }),
    ).toThrow('No app is live on the VPS')
    expect(targets).toEqual([
      { host: 'vps.test', user: 'root', port: '2222', key: undefined },
    ])
  })

  it('without VPS_HOST stops before anything but a dry run', () => {
    expect(() => dbPublish(['--rollback'])).toThrow('VPS_HOST is missing.')
  })

  it('anything else gets the usage', () => {
    for (const argv of [
      [],
      ['--version', 'v1'],
      ['db.sqlite', '--version'],
      ['db.sqlite', '--other', 'v1'],
      ['db.sqlite', '--version', 'v1', 'extra'],
      ['--rollback', 'v1', 'v2'],
      ['--rollback', '--version'],
      ['--build', 'db.sqlite'],
      ['db.sqlite', '--data', 'dados'],
      ['db.sqlite', '--config', 'config'],
      ['db.sqlite', '--force'],
      ['--rollback', '--force'],
      ['db.sqlite', '--version', ''],
    ])
      expect(() => dbPublish(argv)).toThrow(/^Usage: /)
  })
})

/** Row counts of every table, by name. */
function rowCounts(file: string) {
  const db = new DatabaseSync(file, { readOnly: true })
  try {
    const counts: Record<string, number> = {}
    for (const { name } of db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all() as { name: string }[])
      counts[name] = Number(
        (
          db.prepare(`SELECT count(*) AS n FROM "${name}"`).get() as {
            n: number
          }
        ).n,
      )
    return counts
  } finally {
    db.close()
  }
}

/** A real SQLite file stamped with `stamp` in `PRAGMA user_version`. */
function aStampedDatabase(stamp: number) {
  const folder = tempFolder('db-publish')
  const file = join(folder, 'filmes.sqlite')
  const db = new DatabaseSync(file)
  db.exec(`CREATE TABLE t (x INTEGER); PRAGMA user_version = ${stamp};`)
  db.close()
  return file
}

/** `runCommand` with `--build`: what it printed and said. */
function build(
  argv: string[],
  {
    env = {},
    run,
    connect = () => {
      throw new Error('This run should not reach the VPS.')
    },
    paths,
    checkData,
  }: {
    env?: Record<string, string | undefined>
    run?: Runner
    connect?: Parameters<typeof runCommand>[0]['connect']
    paths?: Parameters<typeof runCommand>[0]['paths']
    checkData?: Parameters<typeof runCommand>[0]['checkData']
  } = {},
) {
  const printed: string[] = []
  const said: string[] = []
  runCommand({
    argv: ['--build', ...argv],
    env,
    connect,
    print: (text) => printed.push(text),
    say: (line) => said.push(line),
    here: '/',
    date: DATE,
    paths,
    run,
    checkData,
    // The image the fake VPS has: the one `aVps` deploys.
    head: () => SHA_1,
  })
  const built = said.find((line) => line.startsWith('built '))?.slice(6)
  // A dry run keeps the database it built, for the plan it prints.
  if (built)
    onTestFinished(() =>
      rmSync(dirname(built), { recursive: true, force: true }),
    )
  return { printed: printed.join('\n'), said, built }
}

/** A build process that writes a SQLite header where it is told, and
 * keeps what it was given. */
function fakeBuilder() {
  const calls: {
    command: string
    args: readonly string[]
    env: Record<string, string | undefined>
    seen: string[]
  }[] = []
  const run: Runner = (command, args, { env }) => {
    calls.push({
      command,
      args,
      env,
      seen: [
        ...readdirSync(env.FILMES_DADOS!).map((name) => `data/${name}`),
        ...readdirSync(env.FILMES_CONFIG!).map((name) => `config/${name}`),
      ],
    })
    writeFileSync(env.FILMES_BANCO!, 'SQLite format 3\0built')
    return { status: 0, stdout: '{}', stderr: '' }
  }
  return { run, calls }
}

describe('db:publish --build', () => {
  it('a dry run builds the fixture with the engine and prints the plan for it', () => {
    const fixture = useFixture()
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([key]) => !key.startsWith('FILMES_')),
    )

    const { printed, built } = build(
      [
        '--data',
        fixture.data,
        '--config',
        fixture.config,
        '--version',
        'v1',
        '--dry-run',
      ],
      {
        env: {
          ...env,
          FILMES_CATALOGO: join(ROOT, 'tests/fixture/catalogo'),
          FILMES_HOJE: FIXTURE_TODAY,
          FILMES_LOCAL: join(fixture.root, 'no-local.toml'),
        },
      },
    )

    expect(built).toMatch(/v1\.sqlite$/)
    // One file, in WAL mode (the header's read and write versions are 2),
    // with no -wal or -shm left beside it.
    expect(readdirSync(dirname(built!))).toEqual(['v1.sqlite'])
    expect([...readFileSync(built!).subarray(18, 20)]).toEqual([2, 2])
    expect(printed).toContain(
      `# Then sends ${built} to /opt/filmes/data/db/v1.sqlite.part.`,
    )
    // The same database the engine built from the fixture.
    expect(rowCounts(built!)).toEqual(rowCounts(fixture.database))
    expect(rowCounts(built!)['pessoas']).toBe(6)
  }, 120_000)
})

describe('db:publish --build, where filmes-dados is', () => {
  it('gives the engine filmes-dados and the config where they are', () => {
    const fixture = useFixture()
    const builder = fakeBuilder()

    build(['--data', fixture.data, '--config', fixture.config, '--dry-run'], {
      env: { FILMES_CATALOGO: '/dumps' },
      run: builder.run,
    })

    const [call] = builder.calls
    expect(call!.command).toBe(process.execPath)
    expect(call!.args).toEqual([join(import.meta.dirname, 'db-rebuild.ts')])
    expect(call!.env.FILMES_CATALOGO).toBe('/dumps')
    expect(call!.env.FILMES_DADOS).toBe(fixture.data)
    expect(call!.env.FILMES_CONFIG).toBe(fixture.config)
    expect(call!.seen).toContain('data/people')
    expect(call!.seen).toContain('config/weights.toml')
  })

  it('a publish deletes the built file after the swap', () => {
    const fixture = useFixture()
    const vps = aVps()
    const builder = fakeBuilder()

    const { built } = build(
      ['--data', fixture.data, '--config', fixture.config, '--version', 'v1'],
      {
        env: { VPS_HOST: 'vps.test', FILMES_CATALOGO: '/dumps' },
        run: builder.run,
        connect: () => vps.vps,
        paths: vps.paths,
      },
    )

    const [call] = builder.calls
    expect(vps.live()).toMatchObject({ dbLive: 'v1\n' })
    expect(vps.read(join(vps.db, 'v1.sqlite'))).toBe('SQLite format 3\0built')
    // The built file does not stay behind; filmes-dados does.
    expect(existsSync(dirname(built!))).toBe(false)
    expect(existsSync(call!.env.FILMES_DADOS!)).toBe(true)
  })

  it('takes filmes-dados from FILMES_DADOS', () => {
    const fixture = useFixture()
    const builder = fakeBuilder()

    build(['--config', fixture.config, '--dry-run'], {
      env: { FILMES_DADOS: fixture.data },
      run: builder.run,
    })

    expect(builder.calls).toHaveLength(1)
  })
})

describe('db:publish --build with dumps missing from the manifest', () => {
  /** A build with the engine over a manifest of these dumps, whose files are
   * not there: past the check, the rebuild stops at the first of them. */
  const buildFrom = (
    fixture: Fixture,
    names: readonly string[],
    ...flags: string[]
  ) => {
    const catalog = join(fixture.root, 'dumps')
    mkdirSync(catalog, { recursive: true })
    const dump = { sha256: 'a'.repeat(64), date: '2026-11-20', source: 'x' }
    writeFileSync(
      join(fixture.config, 'catalog-versions.json'),
      JSON.stringify({
        dumps: Object.fromEntries(names.map((name) => [name, dump])),
      }),
    )
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([key]) => !key.startsWith('FILMES_')),
    )
    return () =>
      build(
        [
          '--data',
          fixture.data,
          '--config',
          fixture.config,
          '--dry-run',
          ...flags,
        ],
        {
          env: {
            ...env,
            FILMES_CATALOGO: catalog,
            FILMES_HOJE: FIXTURE_TODAY,
            FILMES_LOCAL: join(fixture.root, 'no-local.toml'),
          },
        },
      )
  }
  const OLDER = [
    'title.basics.tsv.gz',
    'title.ratings.tsv.gz',
    ...[
      'rotulos',
      'ids',
      'elenco',
      'conteudo',
      'atores',
      'series',
      'subgeneros',
      'colecao',
      'criador',
    ].map((group) => `wikidata-${group}.json.gz`),
  ]
  const REBUILD_STARTED = /invalid_versions: .*dump fixado ausente/

  it('refuses, and says which', () => {
    expect(buildFrom(useFixture(), OLDER)).toThrow(
      /has no wikidata-equipe, wikidata-tmdb, .*--allow-missing-dumps/,
    )
  })

  it('goes on with the flag, and with every group there', () => {
    const fixture = useFixture()
    expect(buildFrom(fixture, OLDER, '--allow-missing-dumps')).toThrow(
      REBUILD_STARTED,
    )
    expect(
      buildFrom(fixture, [
        ...OLDER,
        'wikidata-equipe.json.gz',
        'wikidata-tmdb.json.gz',
      ]),
    ).toThrow(REBUILD_STARTED)
  })
})

describe('db:publish --build when the build fails', () => {
  it('without filmes-dados it says how to give it', () => {
    expect(() => build(['--dry-run'])).toThrow(
      '--build needs filmes-dados: pass --data <folder> or set FILMES_DADOS.',
    )
  })

  it("stops with the engine's error, and leaves nothing behind", () => {
    const fixture = useFixture()
    let database = ''
    const failing: Runner = (_, __, { env }) => {
      database = env.FILMES_BANCO!
      return {
        status: 1,
        stdout:
          '{"error": {"code": "missing_catalog", "message": "sem dumps"}}',
        stderr: '',
      }
    }

    expect(() =>
      build(['--data', fixture.data, '--config', fixture.config, '--dry-run'], {
        run: failing,
      }),
    ).toThrow(
      'the engine could not build the database: missing_catalog: sem dumps',
    )
    expect(existsSync(dirname(database))).toBe(false)
  })

  it('a build that never started says what it printed', () => {
    const fixture = useFixture()
    const failing: Runner = () => ({
      status: null,
      stdout: '',
      stderr: 'spawn node ENOENT',
    })

    expect(() =>
      build(['--data', fixture.data, '--config', fixture.config, '--dry-run'], {
        run: failing,
      }),
    ).toThrow(
      'the engine could not build the database: exit signal\nspawn node ENOENT',
    )
  })
})

describe('db:publish --build when the publish stops', () => {
  it('a publish that stops keeps the built file and says how to send it again', () => {
    const fixture = useFixture()
    const vps = aVps({ appLive: false })
    const builder = fakeBuilder()
    let message = ''
    try {
      build(
        ['--data', fixture.data, '--config', fixture.config, '--version', 'v1'],
        {
          env: { VPS_HOST: 'vps.test' },
          run: builder.run,
          connect: () => vps.vps,
          paths: vps.paths,
        },
      )
    } catch (error) {
      message = (error as Error).message
    }

    const file =
      /The database stays at (\S+): pnpm db:publish \S+ --version v1 --sha aaaaaaa$/m.exec(
        message,
      )?.[1]
    expect(message).toContain(
      'The VPS does not have the image filmes-app:sha-aaaaaaa: deploy it first',
    )
    expect(readFileSync(file!, 'utf8')).toBe('SQLite format 3\0built')
    rmSync(dirname(file!), { recursive: true })
  })
})

describe.skipIf(NO_BASH)(
  'db:publish --build when the live schema matches',
  () => {
    it('skips the build and publishes nothing, without showing the host or the key', () => {
      const fixture = useFixture()
      const vps = aVps()
      vps.publishDatabase(aStampedDatabase(SCHEMA_VERSION), 'v1')
      vps.calls()
      const builder = fakeBuilder()
      let checkedData = false

      const { printed, said, built } = build(
        ['--data', fixture.data, '--config', fixture.config, '--version', 'v2'],
        {
          env: { VPS_HOST: 'secret.vps.test', VPS_SSH_KEY: 'super-secret-key' },
          run: builder.run,
          connect: () => vps.vps,
          paths: vps.paths,
          checkData: () => {
            checkedData = true
          },
        },
      )

      expect(builder.calls).toEqual([])
      expect(checkedData).toBe(false)
      expect(built).toBeUndefined()
      expect(vps.live()).toMatchObject({
        database: opens('v1'),
        dbLive: 'v1\n',
      })
      expect(vps.versions()).toEqual(['v1.sqlite'])
      expect(vps.calls().join('\n')).toMatch(
        /^docker run --rm [^\n]*node -e .*PRAGMA user_version.*db.close\(\) \/data\/db\/v1\.sqlite$/s,
      )
      const output = `${printed}\n${said.join('\n')}`
      expect(output).toContain('v1')
      expect(output).toContain(String(SCHEMA_VERSION))
      expect(output).toContain('--force')
      expect(output).not.toContain('secret.vps.test')
      expect(output).not.toContain('super-secret-key')
    })
  },
)

describe.skipIf(NO_BASH)('db:publish --build with --force', () => {
  it('builds and publishes anyway when the live schema matches', () => {
    const fixture = useFixture()
    const vps = aVps()
    vps.publishDatabase(aStampedDatabase(SCHEMA_VERSION), 'v1')
    const builder = fakeBuilder()

    const { built } = build(
      [
        '--data',
        fixture.data,
        '--config',
        fixture.config,
        '--version',
        'v2',
        '--force',
      ],
      {
        env: { VPS_HOST: 'vps.test' },
        run: builder.run,
        connect: () => vps.vps,
        paths: vps.paths,
      },
    )

    expect(builder.calls).toHaveLength(1)
    expect(built).toMatch(/v2\.sqlite$/)
    expect(vps.live()).toMatchObject({ database: opens('v2'), dbLive: 'v2\n' })
  })
})

describe.skipIf(NO_BASH)(
  'db:publish --build when the live schema differs',
  () => {
    it('builds and publishes once, without showing the host or the key', () => {
      const fixture = useFixture()
      const vps = aVps()
      vps.publishDatabase(aStampedDatabase(SCHEMA_VERSION - 1), 'v1')
      const builder = fakeBuilder()
      let connects = 0

      const { said, built } = build(
        ['--data', fixture.data, '--config', fixture.config, '--version', 'v2'],
        {
          env: { VPS_HOST: 'secret.vps.test', VPS_SSH_KEY: 'super-secret-key' },
          run: builder.run,
          connect: () => {
            connects += 1
            return vps.vps
          },
          paths: vps.paths,
        },
      )

      expect(connects).toBe(1)
      expect(builder.calls).toHaveLength(1)
      expect(built).toMatch(/v2\.sqlite$/)
      expect(vps.live()).toMatchObject({
        database: opens('v2'),
        dbLive: 'v2\n',
      })
      const output = said.join('\n')
      expect(output).toContain(String(SCHEMA_VERSION - 1))
      expect(output).toContain(String(SCHEMA_VERSION))
      expect(output).not.toContain('secret.vps.test')
      expect(output).not.toContain('super-secret-key')
    })
  },
)

describe.skipIf(NO_BASH)('db:publish --build live probe edge cases', () => {
  it('stops before building when the live probe gives an unexpected answer', () => {
    const fixture = useFixture()
    const vps = aVps()
    const builder = fakeBuilder()
    const broken: Vps = { ...vps.vps, run: () => 'not-a-probe\n' }

    expect(() =>
      build(
        ['--data', fixture.data, '--config', fixture.config, '--version', 'v2'],
        {
          env: { VPS_HOST: 'secret.vps.test', VPS_SSH_KEY: 'super-secret-key' },
          run: builder.run,
          connect: () => broken,
          paths: vps.paths,
        },
      ),
    ).toThrow('The VPS answered the probe with "not-a-probe".')
    expect(builder.calls).toEqual([])
  })

  it('builds when db-live points to a file the VPS no longer has', () => {
    const fixture = useFixture()
    const vps = aVps()
    writeFileSync(join(vps.paths.folder, 'db-live'), 'gone\n')
    const builder = fakeBuilder()

    build(
      ['--data', fixture.data, '--config', fixture.config, '--version', 'v2'],
      {
        env: { VPS_HOST: 'vps.test' },
        run: builder.run,
        connect: () => vps.vps,
        paths: vps.paths,
      },
    )

    expect(builder.calls).toHaveLength(1)
    expect(vps.live()).toMatchObject({ database: opens('v2'), dbLive: 'v2\n' })
  })
})

it.skipIf(NO_BASH).each([true, false])(
  'uses the committed WAL stamp when the main file matches = %s',
  (matches) => {
    const fixture = useFixture()
    const vps = aVps()
    vps.publishDatabase(aStampedDatabase(matches ? SCHEMA_VERSION : 1), 'v1')
    const writer = new DatabaseSync(join(vps.paths.data, 'db/v1.sqlite'))
    try {
      writer.exec(
        `PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0; PRAGMA user_version=${matches ? 1 : SCHEMA_VERSION}`,
      )
      const builder = fakeBuilder()
      build(
        ['--data', fixture.data, '--config', fixture.config, '--version', 'v2'],
        {
          env: { VPS_HOST: 'vps.test' },
          run: builder.run,
          connect: () => vps.vps,
          paths: vps.paths,
        },
      )
      expect(builder.calls).toHaveLength(matches ? 1 : 0)
    } finally {
      writer.close()
    }
  },
)
