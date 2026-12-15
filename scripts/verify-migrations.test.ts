// Offline end-to-end tests for the PR CI schema-migration gate
// (`scripts/verify-migrations.ts`, #1834), using real temp git repositories
// built over the actual engine and fixture.
import { execFileSync } from 'node:child_process'
import {
  appendFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
} from 'vite-plus/test'
import {
  SCHEMA_VERSION,
  compareDatabases,
} from '../packages/engine/src/index.ts'
import { DatabaseSync } from 'node:sqlite'
import { computeSchemaHash, verifyMigrations } from './verify-migrations.ts'

const REPO = resolve(import.meta.dirname, '..')
const SKIPPED = new Set(['__pycache__', 'local.toml', 'model-tags.jsonl'])

let templateRepo = ''
const tempDirs: string[] = []

function git(cwd: string, ...args: string[]) {
  const env: Record<string, string | undefined> = {}
  for (const [name, value] of Object.entries(process.env))
    if (!name.startsWith('GIT_')) env[name] = value
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: {
      ...env,
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@example.org',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@example.org',
      GIT_CONFIG_NOSYSTEM: '1',
    },
  }).trim()
}

beforeAll(() => {
  templateRepo = mkdtempSync(join(tmpdir(), 'verify-migrations-template-'))
  mkdirSync(join(templateRepo, 'packages/engine'), { recursive: true })
  mkdirSync(join(templateRepo, 'tests/fixture'), { recursive: true })
  cpSync(join(REPO, 'package.json'), join(templateRepo, 'package.json'))
  cpSync(
    join(REPO, 'packages/engine/package.json'),
    join(templateRepo, 'packages/engine/package.json'),
  )
  cpSync(
    join(REPO, 'packages/engine/src'),
    join(templateRepo, 'packages/engine/src'),
    { recursive: true },
  )
  cpSync(join(REPO, 'config'), join(templateRepo, 'config'), {
    recursive: true,
    filter: (path) => !SKIPPED.has(basename(path)),
  })
  for (const folder of ['catalogo', 'dados', 'config', 'gravacoes'])
    cpSync(
      join(REPO, 'tests/fixture', folder),
      join(templateRepo, 'tests/fixture', folder),
      { recursive: true },
    )
  git(templateRepo, 'init', '--quiet', '-b', 'base')
  git(templateRepo, 'add', '--all')
  git(templateRepo, 'commit', '--quiet', '-m', 'base schema')
  git(templateRepo, 'checkout', '--quiet', '-b', 'pr')
  writeFileSync(
    join(templateRepo, '.gitignore'),
    'node_modules/\npackages/engine/node_modules/\n',
  )
})

afterEach(() => {
  while (tempDirs.length > 0)
    rmSync(tempDirs.pop() as string, { recursive: true, force: true })
})

afterAll(() => {
  if (templateRepo) rmSync(templateRepo, { recursive: true, force: true })
})

function cloneTemplate() {
  const root = mkdtempSync(join(tmpdir(), 'verify-migrations-repo-'))
  tempDirs.push(root)
  cpSync(templateRepo, root, { recursive: true })
  symlinkSync(join(REPO, 'node_modules'), join(root, 'node_modules'))
  symlinkSync(
    join(REPO, 'packages/engine/node_modules'),
    join(root, 'packages/engine/node_modules'),
  )
  return root
}

function setSchemaVersion(repo: string, version: number) {
  const file = join(repo, 'packages/engine/src/rebuild/schema-version.ts')
  writeFileSync(
    file,
    readFileSync(file, 'utf8').replace(
      /export const SCHEMA_VERSION = \d+/,
      `export const SCHEMA_VERSION = ${version}`,
    ),
  )
}

function setMigrations(repo: string, entriesSource: string) {
  const file = join(repo, 'packages/engine/src/rebuild/migrations.ts')
  writeFileSync(
    file,
    readFileSync(file, 'utf8').replace(
      /export const SCHEMA_MIGRATIONS: ReadonlyArray<SchemaMigration> = \[[\s\S]*?\]/,
      `export const SCHEMA_MIGRATIONS: ReadonlyArray<SchemaMigration> = [${entriesSource}]`,
    ),
  )
}

describe('verifyMigrations (#1834)', () => {
  it('skips quickly when no schema or migration files changed', async () => {
    const repo = cloneTemplate()
    writeFileSync(join(repo, 'README.md'), 'hello\n')
    git(repo, 'add', 'README.md')
    git(repo, 'commit', '--quiet', '-m', 'docs')

    const result = await verifyMigrations({
      repoRoot: repo,
      baseRef: 'base',
      workspaceRoot: REPO,
      say: () => {},
    })

    expect(result.status).toBe('skipped')
  })

  function probeSchema() {
    const repo = cloneTemplate()
    appendFileSync(
      join(repo, 'packages/engine/src/rebuild/schema/10_catalog.sql'),
      '\nCREATE TABLE probe_keys (filme_id TEXT PRIMARY KEY, key TEXT NOT NULL);\n',
    )
    writeFileSync(
      join(repo, 'packages/engine/src/rebuild/schema/compact/99_probe.sql'),
      'INSERT INTO probe_keys (filme_id, key) SELECT id, chave_titulo FROM filmes;',
    )
    const nextVersion = computeSchemaHash(repo)
    setSchemaVersion(repo, nextVersion)

    return { repo, nextVersion }
  }

  it('rejects a migration that creates the right table but leaves out the rows', async () => {
    const { repo, nextVersion } = probeSchema()
    // Broken migration (leaves probe_keys empty) -> fails with row count diff.
    setMigrations(
      repo,
      `{ from: ${SCHEMA_VERSION}, to: ${nextVersion}, sql: 'CREATE TABLE probe_keys (filme_id TEXT PRIMARY KEY, key TEXT NOT NULL);' }`,
    )
    const broken = await verifyMigrations({
      repoRoot: repo,
      baseRef: 'base',
      workspaceRoot: REPO,
      say: () => {},
    })
    expect(broken).toMatchObject({
      status: 'failed',
      differences: expect.arrayContaining([
        expect.stringContaining('probe_keys'),
      ]),
    })
  }, 30_000)

  it('proves SQL and TypeScript steps against a fresh build of the actual fixture', async () => {
    const { repo, nextVersion } = probeSchema()
    setMigrations(
      repo,
      `{ from: ${SCHEMA_VERSION}, to: 42, sql: 'CREATE TABLE probe_keys (filme_id TEXT PRIMARY KEY, key TEXT NOT NULL);' },
       { from: 42, to: ${nextVersion}, run: (db) => db.exec('INSERT INTO probe_keys (filme_id, key) SELECT id, search_key(titulo) FROM filmes') }`,
    )
    const fixed = await verifyMigrations({
      repoRoot: repo,
      baseRef: 'base',
      workspaceRoot: REPO,
      say: () => {},
    })
    expect(fixed).toEqual({
      status: 'verified',
      baseVersion: SCHEMA_VERSION,
      headVersion: nextVersion,
      steps: 2,
    })
  }, 30_000)

  it('allows an optional-migration fallback when migrations.ts is untouched, but fails closed if migrations.ts changed without a path', async () => {
    const repo = cloneTemplate()
    appendFileSync(
      join(repo, 'packages/engine/src/rebuild/schema/10_catalog.sql'),
      '\nCREATE TABLE fallback_probe (id TEXT PRIMARY KEY);\n',
    )
    const nextVersion = computeSchemaHash(repo)
    setSchemaVersion(repo, nextVersion)

    const fallback = await verifyMigrations({
      repoRoot: repo,
      baseRef: 'base',
      workspaceRoot: REPO,
      say: () => {},
    })
    expect(fallback).toMatchObject({
      status: 'rebuild_required',
      baseVersion: SCHEMA_VERSION,
      headVersion: nextVersion,
    })
    expect(fallback).toMatchObject({
      warning: expect.stringContaining('pnpm db:publish --build'),
    })

    // migrations.ts touched with a wrong `from` -> fails closed!
    setMigrations(
      repo,
      `{ from: 12345, to: ${nextVersion}, sql: 'CREATE TABLE fallback_probe (id TEXT PRIMARY KEY);' }`,
    )
    const typo = await verifyMigrations({
      repoRoot: repo,
      baseRef: 'base',
      workspaceRoot: REPO,
      say: () => {},
    })
    expect(typo).toMatchObject({
      status: 'failed',
      reason: expect.stringMatching(/migrations\.ts changed/i),
    })
  })
})

it.each(['titulos_busca', 'rotulos_busca'])(
  'detects stale %s trigrams even with identical content and document sizes',
  async (table) => {
    const folder = mkdtempSync(join(tmpdir(), 'compare-fts-'))
    tempDirs.push(folder)
    const migrated = join(folder, 'migrated.sqlite')
    const fresh = join(folder, 'fresh.sqlite')
    const index = table + '_fts'
    for (const path of [migrated, fresh]) {
      const db = new DatabaseSync(path)
      db.exec(`CREATE TABLE ${table}(chave TEXT);
 CREATE VIRTUAL TABLE ${index} USING fts5(chave,content='${table}',tokenize='trigram');
 INSERT INTO ${table} VALUES ('${path === fresh ? 'verde' : 'preto'}');
 INSERT INTO ${index}(${index}) VALUES('rebuild');
 UPDATE ${table} SET chave='verde'`)
      db.close()
    }
    const before = readFileSync(migrated)
    const diff = await compareDatabases(migrated, fresh)
    expect(diff.equal).toBe(false)
    expect(diff.differences.join(' ')).toContain(index)
    expect(readFileSync(migrated)).toEqual(before)
    const db = new DatabaseSync(migrated)
    db.exec(`INSERT INTO ${index}(${index}) VALUES('rebuild')`)
    db.close()
    expect((await compareDatabases(migrated, fresh)).equal).toBe(true)
  },
)
