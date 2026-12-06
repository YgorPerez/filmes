// The migration of filmes-dados into users.sqlite and back (#477):
// `importData` copies every tracked file of the work tree byte for byte,
// `exportData` writes the documents back as a tree. The test picks its
// store itself (the sqlite one, over a users.sqlite of its own), so it runs
// on the `git` project only.

import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, test } from 'vite-plus/test'
import {
  consult,
  exportData,
  importData,
  rebuild,
  type Outcome,
  type Vars,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'

const git = (cwd: string, ...args: string[]): string => {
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

/** Bytes that are not UTF-8, as an import ZIP. */
const ZIP = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0xff, 0xfe, 0x00, 0x80])

const put = (root: string, path: string, content: string | Uint8Array) => {
  mkdirSync(dirname(join(root, path)), { recursive: true })
  writeFileSync(join(root, path), content)
}

/** The fixture's filmes-dados, with an import file, committed; the HEAD. */
const committedData = (fixture: Fixture): string => {
  put(fixture.data, 'imports/bruno/letterboxd.zip', ZIP)
  git(fixture.data, 'init', '--quiet', '-b', 'master')
  git(fixture.data, 'add', '--all')
  git(fixture.data, 'commit', '--quiet', '-m', 'initial')
  return git(fixture.data, 'rev-parse', 'HEAD').trim()
}

/** The sqlite store over an empty users.sqlite of the test's own. */
const sqliteVars = (fixture: Fixture): Vars => ({
  FILMES_DATA_STORE: 'sqlite',
  FILMES_USERS_DB: join(fixture.root, 'migrated-users.sqlite'),
})

/** Every file under `root` but `.git`, with its bytes. */
const tree = (root: string): Record<string, Buffer> => {
  const out: Record<string, Buffer> = {}
  const walk = (relative: string) => {
    for (const entry of readdirSync(join(root, relative), {
      withFileTypes: true,
    })) {
      const path = relative === '' ? entry.name : `${relative}/${entry.name}`
      if (entry.isDirectory()) {
        if (path !== '.git') walk(path)
      } else out[path] = readFileSync(join(root, path))
    }
  }
  walk('')
  return out
}

const errorOf = (outcome: Outcome<unknown>) => {
  expect(outcome.exitCode).not.toBe(0)
  return (outcome.output as { error: { code: string; message: string } }).error
}

const changes = (usersDb: string) => {
  const db = new DatabaseSync(usersDb, { readOnly: true })
  try {
    return db
      .prepare('SELECT author_name, message, paths FROM changes ORDER BY id')
      .all()
  } finally {
    db.close()
  }
}

describe('importing filmes-dados into users.sqlite', () => {
  test('exports back the same tree, byte for byte', async () => {
    const fixture = useFixture()
    committedData(fixture)
    const vars = sqliteVars(fixture)
    const out = join(fixture.root, 'exported')

    await fixture.ok(importData(fixture.data), vars)
    await fixture.ok(exportData(out), vars)

    expect(tree(out)).toEqual(tree(fixture.data))
    expect(Object.keys(tree(out))).toContain('imports/bruno/letterboxd.zip')
  })

  test('records one change naming the HEAD it came from', async () => {
    const fixture = useFixture()
    const head = committedData(fixture)
    const vars = sqliteVars(fixture)

    const imported = await fixture.ok(importData(fixture.data), vars)

    expect(imported).toEqual({
      files: Object.keys(tree(fixture.data)).length,
      head,
    })
    const rows = changes(String(vars['FILMES_USERS_DB']))
    expect(rows.map((row) => row['message'])).toEqual([
      `imported from filmes-dados ${head}`,
    ])
  })

  test('copies only the tracked files', async () => {
    const fixture = useFixture()
    put(fixture.data, '.gitignore', 'scratch/\n')
    committedData(fixture)
    put(fixture.data, 'scratch/notes.md', 'not tracked\n')
    const vars = sqliteVars(fixture)
    const out = join(fixture.root, 'exported')

    await fixture.ok(importData(fixture.data), vars)
    await fixture.ok(exportData(out), vars)

    expect(existsSync(join(out, 'scratch'))).toBe(false)
    expect(existsSync(join(out, '.gitignore'))).toBe(true)
  })

  test('refuses a dirty work tree', async () => {
    const fixture = useFixture()
    committedData(fixture)
    put(fixture.data, 'people/new.md', '---\nname: Nova\n---\n')

    const error = errorOf(
      await fixture.run(importData(fixture.data), sqliteVars(fixture)),
    )

    expect(error.code).toBe('invalid_usage')
    expect(error.message).toContain('people/new.md')
  })

  test('refuses a folder that is not a git work tree', async () => {
    const fixture = useFixture()

    const error = errorOf(
      await fixture.run(importData(fixture.data), sqliteVars(fixture)),
    )

    expect(error.code).toBe('invalid_usage')
  })

  test('refuses a store that already has documents', async () => {
    const fixture = useFixture()
    committedData(fixture)
    const vars = sqliteVars(fixture)
    await fixture.ok(importData(fixture.data), vars)

    const error = errorOf(await fixture.run(importData(fixture.data), vars))

    expect(error.code).toBe('invalid_usage')
    expect(changes(String(vars['FILMES_USERS_DB']))).toHaveLength(1)
  })

  test('needs the sqlite store', async () => {
    const fixture = useFixture()
    committedData(fixture)

    const error = errorOf(
      await fixture.run(importData(fixture.data), {
        FILMES_DATA_STORE: 'git',
      }),
    )

    expect(error.code).toBe('invalid_usage')
  })
})

describe('exporting users.sqlite to a tree', () => {
  test('removes the files the store no longer has and leaves .git alone', async () => {
    const fixture = useFixture()
    committedData(fixture)
    const vars = sqliteVars(fixture)
    await fixture.ok(importData(fixture.data), vars)
    put(fixture.data, 'people/gone.md', 'removed from the store\n')
    put(fixture.data, 'old/deep/file.txt', 'gone too\n')
    const head = git(fixture.data, 'rev-parse', 'HEAD').trim()

    const exported = await fixture.ok(exportData(fixture.data), vars)

    expect(existsSync(join(fixture.data, 'people/gone.md'))).toBe(false)
    expect(existsSync(join(fixture.data, 'old'))).toBe(false)
    expect(git(fixture.data, 'rev-parse', 'HEAD').trim()).toBe(head)
    expect(git(fixture.data, 'status', '--porcelain')).toBe('')
    expect(exported.removed).toBe(2)
  })

  test('refuses a folder with files that is not a git work tree', async () => {
    const fixture = useFixture()
    committedData(fixture)
    const vars = sqliteVars(fixture)
    await fixture.ok(importData(fixture.data), vars)
    const elsewhere = join(fixture.root, 'elsewhere')
    put(elsewhere, 'keep.txt', 'someone else’s\n')

    const error = errorOf(await fixture.run(exportData(elsewhere), vars))

    expect(error.code).toBe('invalid_usage')
    expect(readFileSync(join(elsewhere, 'keep.txt'), 'utf8')).toBe(
      'someone else’s\n',
    )
  })
})

/** Every table of the database, its rows sorted. */
const content = async (fixture: Fixture, vars: Vars) => {
  const rows = async (sql: string) =>
    (await fixture.ok(consult(sql), vars)).rows
  const all: Record<string, string[]> = {}
  for (const [table] of await rows(
    "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
  ))
    all[String(table)] = (await rows(`SELECT * FROM "${String(table)}"`))
      .map((row) => JSON.stringify(row))
      .sort()
  return all
}

test('rebuild over the exported tree gives the same rows as over the original', async () => {
  const fixture = useFixture()
  committedData(fixture)
  const vars = sqliteVars(fixture)
  const out = join(fixture.root, 'exported')
  await fixture.ok(importData(fixture.data), vars)
  await fixture.ok(exportData(out), vars)
  const original = { FILMES_BANCO: join(fixture.root, 'original.sqlite') }
  const exported = {
    FILMES_DADOS: out,
    FILMES_BANCO: join(fixture.root, 'exported.sqlite'),
  }

  await fixture.ok(rebuild, original)
  await fixture.ok(rebuild, exported)

  expect(await content(fixture, exported)).toEqual(
    await content(fixture, original),
  )
})
