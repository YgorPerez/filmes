// `pnpm data:import`, `pnpm data:export` and `pnpm data:nightly` over the
// fixture's filmes-dados: the round trip, the nightly right after an import
// (the cutover's empty diff, #483), and the usage. The engine's own tests cover the refusals.
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vite-plus/test'
import { makeEngine, type SchemaMigration } from '@filmes/engine'
import { useFixture } from '../../packages/engine/test/fixture.ts'
import { signedUp } from '../../packages/engine/test/consent.ts'
import { playbackStages } from '../server/playback-stages.ts'
import { closeStarts, keepStart, QUIET_MS } from '../server/playback-starts.ts'
import { runDataStore } from './data-store.ts'

const git = (cwd: string, ...args: string[]) => {
  const env: Record<string, string | undefined> = {}
  for (const [name, value] of Object.entries(process.env))
    if (!name.startsWith('GIT_')) env[name] = value
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: {
      ...env,
      GIT_AUTHOR_NAME: 'Setup',
      GIT_AUTHOR_EMAIL: 'setup@example.org',
      GIT_COMMITTER_NAME: 'Setup',
      GIT_COMMITTER_EMAIL: 'setup@example.org',
      GIT_CONFIG_NOSYSTEM: '1',
    },
  })
}

describe('data-store', () => {
  it('imports filmes-dados and exports it back', async () => {
    const fixture = useFixture()
    git(fixture.data, 'init', '--quiet', '-b', 'master')
    git(fixture.data, 'add', '--all')
    git(fixture.data, 'commit', '--quiet', '-m', 'initial')
    const usersDb = join(fixture.root, 'imported-users.sqlite')
    const out = join(fixture.root, 'exported')
    const printed: string[] = []
    const env = { FILMES_CONFIG: fixture.config }
    const print = (text: string) => printed.push(text)

    expect(
      await runDataStore({
        argv: ['import', fixture.data, usersDb],
        env,
        print,
      }),
    ).toBe(0)
    expect(
      await runDataStore({ argv: ['export', usersDb, out], env, print }),
    ).toBe(0)

    const [imported, exported] = printed.map(
      (text) => JSON.parse(text) as { files: number },
    )
    expect(imported?.files).toBe(exported?.files)
    expect(exported).toMatchObject({ written: imported?.files, removed: 0 })
    const someone = git(fixture.data, 'ls-files').split('\n')[0] ?? ''
    expect(readFileSync(join(out, someone))).toEqual(
      readFileSync(join(fixture.data, someone)),
    )
  })
})

describe('nightly data export', () => {
  it('the nightly right after an import changes nothing in the clone and prints no content (#483)', async () => {
    const fixture = useFixture()
    git(fixture.data, 'init', '--quiet', '-b', 'master')
    git(fixture.data, 'add', '--all')
    git(fixture.data, 'commit', '--quiet', '-m', 'initial')
    const head = git(fixture.data, 'rev-parse', 'HEAD').trim()
    const usersDb = join(fixture.root, 'night-users.sqlite')
    const backups = join(fixture.root, 'night-backups')
    const printed: string[] = []
    const print = (text: string) => printed.push(text)
    const env = {
      FILMES_CONFIG: fixture.config,
      FILMES_HOJE: '2026-11-20',
      FILMES_USERS_DB: usersDb,
      FILMES_DADOS: fixture.data,
      FILMES_BACKUPS: backups,
      // The app's environment during the cutover: it does not stop these.
      FILMES_MAINTENANCE: '1',
    }

    expect(
      await runDataStore({
        argv: ['import', fixture.data, usersDb],
        env,
        print,
      }),
    ).toBe(0)
    expect(await runDataStore({ argv: ['nightly'], env, print })).toBe(0)

    const { files } = JSON.parse(printed[0] ?? '{}') as { files: number }
    expect(JSON.parse(printed[1] ?? '{}')).toEqual({
      date: '2026-11-20',
      backup: 'users-2026-11-20.sqlite',
      removed: 0,
      export: { files, written: 0, removed: 0 },
      changes: 0,
      commit: null,
      pending: 0,
      failures: 0,
    })
    expect(git(fixture.data, 'rev-parse', 'HEAD').trim()).toBe(head)
    expect(git(fixture.data, 'status', '--porcelain')).toBe('')
    expect(readdirSync(backups)).toEqual(['users-2026-11-20.sqlite'])
  })
})

describe('one-off data transfer', () => {
  it('the one-off counts, applies with --apply and prints counts only (#1152)', async () => {
    const fixture = useFixture()
    git(fixture.data, 'init', '--quiet', '-b', 'master')
    git(fixture.data, 'add', '--all')
    git(fixture.data, 'commit', '--quiet', '-m', 'initial')
    const usersDb = join(fixture.root, 'social-users.sqlite')
    const env = {
      FILMES_CONFIG: fixture.config,
      FILMES_HOJE: '2026-11-20',
      FILMES_USERS_DB: usersDb,
    }
    const printed: string[] = []
    const print = (text: string) => printed.push(text)
    await runDataStore({
      argv: ['import', fixture.data, usersDb],
      env,
      print: () => {},
    })
    // Bruno and Vera, Donos of before sign-up, keep everyone; Iara claims
    // her own Pessoa.
    const engine = makeEngine({
      ...env,
      FILMES_DATA_STORE: 'sqlite',
      FILMES_BANCO: `${usersDb}.no-database`,
    })
    for (const who of ['bruno', 'vera', 'iara'])
      await engine.run(
        signedUp({ sub: who, email: `${who}@example.org`, name: who }),
      )
    await engine.dispose()
    const social = (...argv: string[]) =>
      runDataStore({ argv: ['social', ...argv], env, print })

    expect(await social('follows')).toBe(0)
    expect(await social('follows', '--apply')).toBe(0)
    expect(await social('follows', '--apply')).toBe(0)
    expect(await social('profiles', '--apply')).toBe(0)
    expect(await social('keepers', 'bruno')).toBe(0)
    expect(await social('keepers', 'bruno', '--apply')).toBe(0)
    expect(await social('keepers', 'rosa', '--apply')).toBe(2)

    const follows = { profiles: 3, pairs: 6, blocked: 0 }
    expect(printed.map((text) => JSON.parse(text) as unknown)).toEqual([
      { applied: false, ...follows, existing: 0, added: 6, documents: 3 },
      { applied: true, ...follows, existing: 0, added: 6, documents: 3 },
      { applied: true, ...follows, existing: 6, added: 0, documents: 0 },
      { applied: true, profiles: 3, closed: 0 },
      { applied: false, kept: 5, inHousehold: 2, onlyAccess: 0, dropped: 3 },
      { applied: true, kept: 5, inHousehold: 2, onlyAccess: 0, dropped: 3 },
      { error: { code: 'invalid_usage' } },
    ])
    expect(printed.join('\n')).not.toMatch(/bruno|vera|iara|rosa|example/)
  })
})

describe('data-store arguments', () => {
  it('the one-off needs a part it knows, a slug for the keepers and FILMES_USERS_DB', async () => {
    const env = { FILMES_USERS_DB: '/nowhere/users.sqlite' }
    const code = (argv: string[], vars: Record<string, string> = env) =>
      runDataStore({ argv: ['social', ...argv], env: vars, print: () => {} })

    expect(await code(['everything'])).toBe(2)
    expect(await code(['keepers'])).toBe(2)
    expect(await code(['keepers', 'bruno', 'vera'])).toBe(2)
    expect(await code(['profiles', 'bruno'])).toBe(2)
    expect(await code(['profiles'], {})).toBe(2)
  })

  it('the nightly needs FILMES_USERS_DB', async () => {
    const printed: string[] = []

    const code = await runDataStore({
      argv: ['nightly'],
      env: {},
      print: (text) => printed.push(text),
    })

    expect(code).toBe(2)
    expect(printed.join('\n')).toContain('pnpm data:nightly')
  })

  it('prints the usage for anything else', async () => {
    const printed: string[] = []

    const code = await runDataStore({
      argv: ['import', 'only-one'],
      env: {},
      print: (text) => printed.push(text),
    })

    expect(code).toBe(2)
    expect(printed.join('\n')).toContain('pnpm data:import')
  })
})

const migrations: SchemaMigration[] = [
  {
    from: 10,
    to: 20,
    sql: "ALTER TABLE items ADD COLUMN kind TEXT NOT NULL DEFAULT 'film';",
  },
]

async function migrationCommand(argv: string[], target = 20, expected = 0) {
  const lines: string[] = []
  const code = await runDataStore({
    argv,
    env: {},
    print: (line) => lines.push(line),
    migrationOptions: { target, migrations },
  })
  expect(code).toBe(expected)
  return JSON.parse(lines[0] ?? '{}') as unknown
}

it('checks and migrates a coherent WAL copy through the ops CLI', async () => {
  const fixture = useFixture()
  const liveDb = join(fixture.root, 'live.sqlite')
  const migratedDb = join(fixture.root, 'migrated.sqlite')
  const writer = new DatabaseSync(liveDb)
  writer.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA wal_autocheckpoint = 0;
      CREATE TABLE items (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
      INSERT INTO items VALUES (1, 'base');
      PRAGMA user_version = 10;
    `)
  const reader = new DatabaseSync(liveDb, { readOnly: true })
  reader.exec('BEGIN; SELECT * FROM items;')
  writer.exec("INSERT INTO items VALUES (2, 'wal');")

  try {
    expect(await migrationCommand(['migrate-check', liveDb])).toEqual({
      status: 'migratable',
      from: 10,
      to: 20,
      steps: 1,
    })
    expect(await migrationCommand(['migrate', liveDb, migratedDb])).toEqual({
      status: 'migrated',
      from: 10,
      to: 20,
      steps: 1,
    })
    expect(await migrationCommand(['migrate-check', migratedDb])).toEqual({
      status: 'up_to_date',
      from: 20,
      to: 20,
      steps: 0,
    })
    const verify = new DatabaseSync(migratedDb, { readOnly: true })
    try {
      expect(
        verify.prepare('SELECT id, name, kind FROM items ORDER BY id').all(),
      ).toEqual([
        { id: 1, name: 'base', kind: 'film' },
        { id: 2, name: 'wal', kind: 'film' },
      ])
    } finally {
      verify.close()
    }
  } finally {
    reader.exec('END;')
    reader.close()
    writer.close()
  }
})

it('reports an unavailable migration or missing database without creating a copy', async () => {
  const { root } = useFixture()
  const source = join(root, 'old.sqlite')
  const destination = join(root, 'failed.sqlite')
  const db = new DatabaseSync(source)
  db.exec('PRAGMA user_version = 10')
  db.close()
  expect(await migrationCommand(['migrate-check', source], 99)).toEqual({
    status: 'rebuild_required',
    from: 10,
    to: 99,
    steps: 0,
  })
  expect(
    await migrationCommand(['migrate', source, destination], 99, 1),
  ).toMatchObject({ error: { code: 'outdated_database' } })
  expect(existsSync(destination)).toBe(false)
  expect(
    await migrationCommand(['migrate-check', destination], 20, 1),
  ).toMatchObject({ error: { code: 'missing_database' } })
})

it('does not infer migration errors from path names', async () => {
  const { root } = useFixture()
  const source = join(root, 'source.sqlite')
  const occupied = join(root, 'no migration.sqlite')
  const db = new DatabaseSync(source)
  db.exec('PRAGMA user_version=10')
  db.close()
  new DatabaseSync(occupied).close()
  expect(
    await migrationCommand(['migrate', source, occupied], 20, 1),
  ).toMatchObject({ error: { code: 'internal' } })
})

it('prints only aggregate voting data without a derived database', async () => {
  const fixture = useFixture()
  const output: string[] = []
  expect(
    await runDataStore({
      argv: ['voting'],
      env: { ...fixture.vars, FILMES_USERS_DB: fixture.usersDb },
      print: (text) => output.push(text),
    }),
  ).toBe(0)
  expect(JSON.parse(output[0]!)).toMatchObject({
    starts: 0,
    firstPassPercent: null,
    automaticRepeats: 0,
  })
})

it('prints how long the plays took between two days, and opens nothing that is not there', async () => {
  const { root } = useFixture()
  const path = join(root, 'stages.sqlite')
  const output: string[] = []
  const run = (...days: string[]) =>
    runDataStore({
      argv: ['playback', ...days],
      env: { FILMES_PLAYBACK_STAGES: path },
      print: (text) => output.push(text),
    })
  expect(await run()).toBe(1)
  const stages = playbackStages(path, () => Date.UTC(2026, 10, 20))
  stages.record({ client: 'app', device: 'tv', route: 'torrent' }, [
    { stage: 'firstFrame', ms: 8000, ended: 'ok' },
  ])
  stages.close()
  expect(await run('2026-11-20', '2026-11-20')).toBe(0)
  expect(JSON.parse(output[1]!)).toMatchObject({
    plays: [{ client: 'app', device: 'tv', started: 1, failed: 0, left: 0 }],
    stages: [{ stage: 'firstFrame', count: 1, medianMs: 8000 }],
  })
  expect(await run('2026-11-21')).toBe(0)
  expect(JSON.parse(output[2]!)).toEqual({
    plays: [],
    stages: [],
    resumes: [],
    copies: [],
    conversions: [],
  })
  expect(await run('ontem')).toBe(2)
})

it('prints what the last starts of each mode say, and opens nothing that is not there', async () => {
  const fixture = useFixture()
  const path = join(fixture.root, 'filmes-speed.sqlite')
  const output: string[] = []
  const run = (...more: string[]) =>
    runDataStore({
      argv: ['starts', ...more],
      env: { FILMES_SPEED_DB: path, FILMES_HOJE: '2026-11-20' },
      print: (text) => output.push(text),
    })
  expect(await run()).toBe(1)
  const at = 1_797_000_000_000
  const events = [
    { type: 'started', at, trigger: 'play' },
    { type: 'failed', at: at + 900, why: 'no-source' },
  ]
  const id = 'a'.repeat(32)
  const start = { id, mode: 'computer', sample: 'real', events }
  const engine = makeEngine({ ...fixture.vars, FILMES_SPEED_DB: path })
  expect(await keepStart(engine, { start }, 'bruno')).toMatchObject({
    exitCode: 0,
  })
  await closeStarts(engine, Date.now() + QUIET_MS)
  await engine.dispose()
  expect(await run()).toBe(0)
  expect(JSON.parse(output[1]!)).toMatchObject({
    real: {
      computer: {
        partial: true,
        goalMet: null,
        conclusive: 1,
        otherMisses: { 'no-source': 1 },
      },
    },
    withoutStarts: ['cast', 'fire-tv', 'android-tv', 'tv-browser', 'phone'],
  })
  expect(output[1]).not.toContain(id)
  expect(await run('2026-11-20')).toBe(2)
})
