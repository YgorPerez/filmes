import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { join, dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Effect } from 'effect'
import { describe, expect, test } from 'vite-plus/test'
import {
  DataStore,
  ENGINE_AUTHOR,
  engineError,
  type Author,
  type DataStoreShape,
  type Vars,
  consult,
  exportData,
  importData,
  rebuild,
  type Outcome,
  editReceipt,
  saveEditReceipt,
  signIn,
  nightlyBackup,
  nightlyDelay,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { execFileSync, spawnSync } from 'node:child_process'

describe('data store sqlite', () => {
  const IARA: Author = { name: 'Iara', email: 'iara@example.org' }

  const store = <A, E>(use: (s: DataStoreShape) => Effect.Effect<A, E>) =>
    Effect.flatMap(DataStore, use)

  /** The fixture with the sqlite store over a users.sqlite of the test's
   * own, empty. */
  const useSqlite = (): { fixture: Fixture; usersDb: string; vars: Vars } => {
    const fixture = useFixture()
    const usersDb = join(fixture.root, 'scratch-users.sqlite')
    return {
      fixture,
      usersDb,
      vars: { FILMES_DATA_STORE: 'sqlite', FILMES_USERS_DB: usersDb },
    }
  }

  const query = (file: string, sql: string) => {
    const db = new DatabaseSync(file, { readOnly: true })
    try {
      return db.prepare(sql).all()
    } finally {
      db.close()
    }
  }

  describe('DataStore over users.sqlite', () => {
    test('writes text and bytes, lists and reads them back, and removes them', async () => {
      const { fixture, vars } = useSqlite()
      const bytes = new Uint8Array([0, 159, 146, 150])
      await fixture.ok(
        store((s) =>
          s.transaction({ author: IARA, message: 'scratch' }, () =>
            Effect.gen(function* () {
              yield* s.write('scratch/b.md', 'olá\n')
              yield* s.write('scratch/a.md', 'oi\n')
              yield* s.write('imports/zed/b.bin', bytes)
            }),
          ),
        ),
        vars,
      )
      expect(
        await fixture.ok(
          store((s) => s.read('scratch/b.md')),
          vars,
        ),
      ).toBe('olá\n')
      expect(
        await fixture.ok(
          store((s) => s.readBytes('imports/zed/b.bin')),
          vars,
        ),
      ).toEqual(bytes)
      expect(
        await fixture.ok(
          store((s) => s.list('scratch')),
          vars,
        ),
      ).toEqual(['scratch/a.md', 'scratch/b.md'])
      expect(
        await fixture.ok(
          store((s) => s.list('scrat')),
          vars,
        ),
      ).toEqual([])
      expect(
        await fixture.ok(
          store((s) => s.read('nada.md')),
          vars,
        ),
      ).toBe(null)
      await fixture.ok(
        store((s) => s.remove('scratch/a.md')),
        vars,
      )
      await fixture.ok(
        store((s) => s.remove('scratch/a.md')),
        vars,
      )
      expect(
        await fixture.ok(
          store((s) => s.list('')),
          vars,
        ),
      ).toEqual(['imports/zed/b.bin', 'scratch/b.md'])
    })

    test('a transaction is one row in changes, with its author, message and paths', async () => {
      const { fixture, usersDb, vars } = useSqlite()
      await fixture.ok(
        store((s) =>
          s.transaction({ author: IARA, message: 'veto bruno: terror' }, () =>
            Effect.gen(function* () {
              yield* s.write('people/bruno.md', 'a\n')
              yield* s.write('people/bruno.md', 'b\n')
              yield* s.remove('people/zed.md')
            }),
          ),
        ),
        vars,
      )
      await fixture.ok(
        store((s) =>
          s.transaction({ author: IARA, message: 'nada' }, () => Effect.void),
        ),
        vars,
      )
      expect(
        query(
          usersDb,
          'SELECT author_name, author_email, message, paths FROM changes',
        ),
      ).toEqual([
        {
          author_name: 'Iara',
          author_email: 'iara@example.org',
          message: 'veto bruno: terror',
          paths: '["people/bruno.md"]',
        },
      ])
    })

    test('keeps the Títulos acrescentados in their own table, each once, in tconst order, with a change naming the list', async () => {
      const { fixture, usersDb, vars } = useSqlite()
      const add = (tconst: string, tmdbId: number, addedOn: string) =>
        store((s) =>
          s.transaction(
            { author: ENGINE_AUTHOR, message: `catalog add ${tconst}` },
            () =>
              s.addToCatalog([
                {
                  tconst,
                  kind: 'film',
                  tmdbId,
                  addedOn,
                  title: 'Guardiões, "Hora Final"',
                  originalTitle: 'Guardians: Final Hour',
                  year: 2026,
                  poster: 'https://image.tmdb.org/t/p/w185/g.jpg',
                },
              ]),
          ),
        )
      await fixture.ok(add('tt9200602', 64005, '2026-11-20'), vars)
      await fixture.ok(add('tt9200601', 64006, '2026-11-20'), vars)
      await fixture.ok(add('tt9200602', 1, '2026-11-21'), vars)

      expect(
        await fixture.ok(
          store((s) => s.catalogAdditions),
          vars,
        ),
      ).toEqual([
        {
          tconst: 'tt9200601',
          kind: 'film',
          tmdbId: 64006,
          addedOn: '2026-11-20',
          title: 'Guardiões, "Hora Final"',
          originalTitle: 'Guardians: Final Hour',
          year: 2026,
          poster: 'https://image.tmdb.org/t/p/w185/g.jpg',
        },
        expect.objectContaining({
          tconst: 'tt9200602',
          kind: 'film',
          tmdbId: 64005,
          addedOn: '2026-11-20',
        }),
      ])
      expect(
        await fixture.ok(
          store((s) => s.list('')),
          vars,
        ),
      ).toEqual([])
      expect(query(usersDb, 'SELECT message, paths FROM changes')).toEqual([
        {
          message: 'catalog add tt9200602',
          paths: '["catalog/additions.jsonl"]',
        },
        {
          message: 'catalog add tt9200601',
          paths: '["catalog/additions.jsonl"]',
        },
      ])
    })

    test('inside a transaction, a read sees what the transaction wrote', async () => {
      const { fixture, vars } = useSqlite()
      const seen = await fixture.ok(
        store((s) =>
          s.transaction({ author: ENGINE_AUTHOR, message: 'x' }, () =>
            Effect.andThen(s.write('a.md', 'novo\n'), s.read('a.md')),
          ),
        ),
        vars,
      )
      expect(seen).toBe('novo\n')
    })

    test('a failing use leaves both databases as they were', async () => {
      const { fixture, usersDb, vars } = useSqlite()
      const outcome = await fixture.run(
        store((s) =>
          s.transaction({ author: IARA, message: 'falha' }, (db) =>
            Effect.gen(function* () {
              yield* s.write('people/zed.md', 'zed\n')
              yield* db.run(
                "UPDATE pessoas SET nome = 'Outro' WHERE slug = 'bruno'",
              )
              return yield* engineError('invalid_data', 'no meio')
            }),
          ),
        ),
        vars,
      )
      expect(outcome.exitCode).toBe(1)
      expect(
        await fixture.ok(
          store((s) => s.read('people/zed.md')),
          vars,
        ),
      ).toBe(null)
      expect(query(usersDb, 'SELECT * FROM changes')).toEqual([])
      expect(
        query(
          fixture.database,
          "SELECT nome FROM pessoas WHERE slug = 'bruno'",
        ),
      ).toEqual([{ nome: 'Bruno' }])
    })

    test('two concurrent transactions from two fibers run one after the other', async () => {
      const { fixture, vars } = useSqlite()
      const bump = (s: DataStoreShape) =>
        s.transaction({ author: ENGINE_AUTHOR, message: 'bump' }, () =>
          Effect.gen(function* () {
            const count = Number((yield* s.read('count.txt')) ?? '0')
            yield* Effect.yieldNow
            yield* s.write('count.txt', String(count + 1))
          }),
        )
      await fixture.ok(
        store((s) => Effect.all([bump(s), bump(s)], { concurrency: 2 })),
        vars,
      )
      expect(
        await fixture.ok(
          store((s) => s.read('count.txt')),
          vars,
        ),
      ).toBe('2')
    })

    test('users.sqlite is in WAL mode and keeps its writes across a restart', async () => {
      const { fixture, usersDb, vars } = useSqlite()
      await fixture.ok(
        store((s) =>
          s.transaction({ author: IARA, message: 'x' }, () =>
            s.write('a.md', 'ficou\n'),
          ),
        ),
        vars,
      )
      expect(query(usersDb, 'PRAGMA journal_mode')).toEqual([
        { journal_mode: 'wal' },
      ])
      // `fixture.ok` disposes its engine: this read is another process's.
      expect(
        await fixture.ok(
          store((s) => s.read('a.md')),
          vars,
        ),
      ).toBe('ficou\n')
    })

    test('users.sqlite defaults to beside the database, named after it', async () => {
      const { fixture } = useSqlite()
      await fixture.ok(
        store((s) =>
          s.transaction({ author: IARA, message: 'x' }, () =>
            s.write('a.md', 'x'),
          ),
        ),
        { FILMES_DATA_STORE: 'sqlite' },
      )
      expect(existsSync(join(fixture.root, 'filmes-users.sqlite'))).toBe(true)
    })

    test('pushes nothing without a remote', async () => {
      const { fixture, vars } = useSqlite()
      expect(
        await fixture.ok(
          store((s) => s.status),
          vars,
        ),
      ).toMatchObject({
        enabled: false,
        pending: 0,
        alert: false,
      })
    })

    test('with a remote, the push queue is the clone of filmes-dados', async () => {
      const { fixture, vars } = useSqlite()
      expect(
        await fixture.ok(
          store((s) => s.status),
          {
            ...vars,
            FILMES_DATA_REMOTE: join(fixture.root, 'remote.git'),
          },
        ),
      ).toMatchObject({ enabled: true, pending: 0 })
    })

    test('another FILMES_DATA_STORE is invalid_config', async () => {
      const { fixture } = useSqlite()
      expect(
        await fixture.run(
          store((s) => s.read('a.md')),
          {
            FILMES_DATA_STORE: 'postgres',
          },
        ),
      ).toMatchObject({ output: { error: { code: 'invalid_config' } } })
    })
  })
})

describe('data transfer', () => {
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
    return (outcome.output as { error: { code: string; message: string } })
      .error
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

    test('the list of the Títulos acrescentados comes in as rows and goes back as the same JSON Lines', async () => {
      const fixture = useFixture()
      const lines =
        '{"tconst":"tt9200601","tmdbId":64006,"addedOn":"2026-11-20","title":"Guardiões, \\"Hora Final\\"","originalTitle":"Guardians: Final Hour","year":2026,"poster":"https://image.tmdb.org/t/p/w185/g.jpg"}\n' +
        '{"tconst":"tt9200602","tmdbId":64005,"addedOn":"2026-11-21","title":"Longe Demais","originalTitle":"Too Far Gone","year":null,"poster":null}\n' +
        // A Série de TV an import brought (#4185).
        '{"tconst":"tt9418602","tmdbId":418602,"addedOn":"2026-11-21","title":"Ruas de Vidro","originalTitle":"Glass Streets","year":2009,"poster":null,"kind":"show"}\n'
      put(fixture.data, 'catalog/additions.jsonl', lines)
      committedData(fixture)
      const vars = sqliteVars(fixture)
      const out = join(fixture.root, 'exported')

      await fixture.ok(importData(fixture.data), vars)
      const additions = await fixture.ok(
        Effect.flatMap(DataStore, (s) => s.catalogAdditions),
        vars,
      )
      const documents = await fixture.ok(
        Effect.flatMap(DataStore, (s) => s.list('catalog')),
        vars,
      )
      await fixture.ok(exportData(out), vars)

      expect(additions).toEqual([
        {
          tconst: 'tt9200601',
          kind: 'film',
          tmdbId: 64006,
          addedOn: '2026-11-20',
          title: 'Guardiões, "Hora Final"',
          originalTitle: 'Guardians: Final Hour',
          year: 2026,
          poster: 'https://image.tmdb.org/t/p/w185/g.jpg',
        },
        {
          tconst: 'tt9200602',
          kind: 'film',
          tmdbId: 64005,
          addedOn: '2026-11-21',
          title: 'Longe Demais',
          originalTitle: 'Too Far Gone',
          year: null,
          poster: null,
        },
        {
          tconst: 'tt9418602',
          tmdbId: 418602,
          addedOn: '2026-11-21',
          title: 'Ruas de Vidro',
          originalTitle: 'Glass Streets',
          year: 2009,
          poster: null,
          kind: 'show',
        },
      ])
      expect(documents).toEqual([])
      expect(tree(out)).toEqual(tree(fixture.data))
    })

    test('a list of the Títulos acrescentados out of shape is invalid_data', async () => {
      const fixture = useFixture()
      put(
        fixture.data,
        'catalog/additions.jsonl',
        '{"tconst":"tt9200601","tmdbId":64006}\n',
      )
      committedData(fixture)

      const error = errorOf(
        await fixture.run(importData(fixture.data), sqliteVars(fixture)),
      )
      expect(error.code).toBe('invalid_data')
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
})

describe('nightly', () => {
  const IARA: Author = { name: 'Iara', email: 'iara@example.org' }

  const BRUNO: Author = { name: 'Bruno', email: 'bruno@example.org' }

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

  interface Night {
    readonly remote: string
    readonly backups: string
    readonly vars: Vars
  }

  /** The fixture's filmes-dados committed and pushed to a bare remote, and
   * imported into a users.sqlite of the test's own: the VPS after the
   * cutover. */
  const nightOn = async (fixture: Fixture, history = false): Promise<Night> => {
    const remote = join(fixture.root, 'remote.git')
    git(fixture.root, 'init', '--quiet', '--bare', '-b', 'master', remote)
    git(fixture.data, 'init', '--quiet', '-b', 'master')
    git(fixture.data, 'add', '--all')
    git(fixture.data, 'commit', '--quiet', '-m', 'initial')
    if (history)
      git(fixture.data, 'commit', '--quiet', '--allow-empty', '-m', 'second')
    git(fixture.data, 'remote', 'add', 'origin', remote)
    git(fixture.data, 'push', '--quiet', '-u', 'origin', 'master')
    const backups = join(fixture.root, 'backups')
    const vars: Vars = {
      FILMES_DATA_STORE: 'sqlite',
      FILMES_USERS_DB: join(fixture.root, 'night-users.sqlite'),
      FILMES_BACKUPS: backups,
      FILMES_DATA_REMOTE: remote,
    }
    await fixture.ok(importData(fixture.data), vars)
    return { remote, backups, vars }
  }

  const write = (author: Author, message: string, path: string, text: string) =>
    Effect.flatMap(DataStore, (store) =>
      store.transaction({ author, message }, () => store.write(path, text)),
    )

  /** The remote's commits, newest first: `author <email>|subject|body`. */
  const remoteLog = (remote: string): string[] =>
    git(remote, 'log', '--format=%an <%ae>|%s|%b%x00', 'master')
      .split('\0')
      .map((entry) => entry.trim())
      .filter((entry) => entry !== '')

  const errorOf = (outcome: Outcome<unknown>) => {
    expect(outcome.exitCode).not.toBe(0)
    return (outcome.output as { error: { code: string; message: string } })
      .error
  }

  describe('the nightly export to filmes-dados', () => {
    test('the nightly SQLite copy restores a lost edit reply', async () => {
      const fixture = useFixture()
      const { vars } = await nightOn(fixture)
      const email = 'receipt@example.org'
      const account = await fixture.ok(
        signIn({ email, name: 'Receipt', sub: 'receipt' }),
        vars,
      )
      if (account.kind !== 'account') throw Error('missing account')
      const key = { email, person: account.login.person, operation: 'offline' }
      const answer = { payload: 'digest', destination: 'saved' }
      await fixture.ok(saveEditReceipt(key, answer), vars)
      const { backup } = await fixture.ok(nightlyBackup, vars)
      expect(
        await fixture.ok(editReceipt(key), {
          ...vars,
          FILMES_USERS_DB: backup,
        }),
      ).toEqual(answer)
    })

    test('the copy and the export carry the list of the Títulos acrescentados', async () => {
      const fixture = useFixture()
      const { remote, vars } = await nightOn(fixture)
      const addition = {
        tconst: 'tt9200601',
        kind: 'film' as const,
        tmdbId: 64006,
        addedOn: '2026-11-20',
        title: 'Guardiões: Hora Final',
        originalTitle: 'Guardians: Final Hour',
        year: 2026,
        poster: null,
      }
      const show = {
        tconst: 'tt9418602',
        tmdbId: 418602,
        addedOn: '2026-11-21',
        title: 'Ruas de Vidro',
        originalTitle: 'Glass Streets',
        year: 2009,
        poster: null,
        kind: 'show' as const,
      }
      await fixture.ok(
        Effect.flatMap(DataStore, (s) =>
          s.transaction({ author: ENGINE_AUTHOR, message: 'catalog add' }, () =>
            s.addToCatalog([addition, show]),
          ),
        ),
        vars,
      )

      const { backup } = await fixture.ok(nightlyBackup, vars)

      expect(
        await fixture.ok(
          Effect.flatMap(DataStore, (s) => s.catalogAdditions),
          { ...vars, FILMES_USERS_DB: backup },
        ),
      ).toEqual([addition, show])
      expect(git(remote, 'show', 'master:catalog/additions.jsonl')).toBe(
        '{"tconst":"tt9200601","tmdbId":64006,"addedOn":"2026-11-20","title":"Guardiões: Hora Final","originalTitle":"Guardians: Final Hour","year":2026,"poster":null}\n' +
          '{"tconst":"tt9418602","tmdbId":418602,"addedOn":"2026-11-21","title":"Ruas de Vidro","originalTitle":"Glass Streets","year":2009,"poster":null,"kind":"show"}\n',
      )
    })

    test('one commit that replaces the history, with the messages of both writes; nothing the second time', async () => {
      const fixture = useFixture()
      const { remote, backups, vars } = await nightOn(fixture)
      await fixture.ok(
        write(IARA, 'veto iara: terror', 'people/zz-iara-note.md', 'oi\n'),
        vars,
      )
      await fixture.ok(
        write(BRUNO, 'skip bruno: Cais 2', 'people/zz-bruno-note.md', 'olá\n'),
        vars,
      )

      const first = await fixture.ok(nightlyBackup, vars)

      // The fixture's 'initial' commit is gone from the remote's branch.
      const log = remoteLog(remote)
      expect(log).toHaveLength(1)
      const [subject, body] = log[0]!.split('|').slice(1)
      expect(log[0]).toMatch(/^filmes <>\|/)
      expect(subject).toBe('nightly export 2026-11-20')
      expect(body).toContain('Iara: veto iara: terror')
      expect(body).toContain('Bruno: skip bruno: Cais 2')
      expect(body).not.toContain('@example.org')
      expect(git(remote, 'show', 'master:people/zz-bruno-note.md')).toBe(
        'olá\n',
      )
      expect(first).toMatchObject({
        date: '2026-11-20',
        export: { written: 2, removed: 0 },
        push: { enabled: true, pending: 0, failures: 0 },
      })
      expect(first.commit).toBe(git(remote, 'rev-parse', 'master').trim())

      const second = await fixture.ok(nightlyBackup, vars)

      expect(remoteLog(remote)).toHaveLength(1)
      expect(second).toMatchObject({ commit: null, changes: 0 })
      // The same day's copy is replaced.
      expect(readdirSync(backups)).toEqual(['users-2026-11-20.sqlite'])
    })

    test('a clone with history and nothing new still ends as one root commit with the same tree (#917)', async () => {
      const fixture = useFixture()
      const { remote, vars } = await nightOn(fixture, true)
      const tree = git(fixture.data, 'rev-parse', 'HEAD^{tree}').trim()

      const night = await fixture.ok(nightlyBackup, vars)

      expect(night.commit).not.toBeNull()
      expect(night).toMatchObject({ push: { failures: 0 } })
      expect(git(fixture.data, 'rev-list', '--all').trim()).toBe(night.commit)
      expect(git(remote, 'rev-list', '--all').trim()).toBe(night.commit)
      expect(git(remote, 'rev-parse', 'master^{tree}').trim()).toBe(tree)
      expect(remoteLog(remote)[0]).toMatch(
        /^filmes <>\|nightly export 2026-11-20\|/,
      )

      const again = await fixture.ok(nightlyBackup, vars)

      expect(again.commit).toBeNull()
      expect(git(remote, 'rev-list', '--all').trim()).toBe(night.commit)
    })

    test('the next night replaces the commit, listing only its own changes', async () => {
      const fixture = useFixture()
      const { remote, vars } = await nightOn(fixture)
      await fixture.ok(write(IARA, 'first night', 'a.md', '1\n'), vars)
      await fixture.ok(write(IARA, 'gone soon', 'gone.md', 'x\n'), vars)
      await fixture.ok(nightlyBackup, vars)
      const first = git(remote, 'rev-parse', 'master').trim()
      await fixture.ok(
        Effect.flatMap(DataStore, (store) =>
          store.transaction({ author: BRUNO, message: 'second night' }, () =>
            Effect.andThen(store.write('a.md', '2\n'), store.remove('gone.md')),
          ),
        ),
        vars,
      )

      const night = await fixture.ok(nightlyBackup, vars)

      expect(night.changes).toBe(1)
      const log = remoteLog(remote)
      expect(log).toHaveLength(1)
      expect(log[0]).toContain('Bruno: second night')
      expect(log[0]).not.toContain('first night')
      expect(git(remote, 'rev-list', '--all').trim()).toBe(night.commit)
      expect(
        git(remote, 'ls-tree', '-r', '--name-only', 'master'),
      ).not.toContain('gone.md')
      // Nor does the clone keep the night before.
      expect(() => git(fixture.data, 'cat-file', '-e', first)).toThrow(
        /Command failed/,
      )
    })

    test('does not overwrite a remote that moved since the last push', async () => {
      const fixture = useFixture()
      const { remote, vars } = await nightOn(fixture)
      const other = join(fixture.root, 'other')
      git(fixture.root, 'clone', '--quiet', remote, other)
      writeFileSync(join(other, 'elsewhere.md'), 'x\n')
      git(other, 'add', 'elsewhere.md')
      git(other, 'commit', '--quiet', '-m', 'from elsewhere')
      git(other, 'push', '--quiet', 'origin', 'master')
      const theirs = git(remote, 'rev-parse', 'master').trim()
      await fixture.ok(write(IARA, 'veto', 'a.md', '1\n'), vars)

      const night = await fixture.ok(nightlyBackup, vars)

      expect(git(remote, 'rev-parse', 'master').trim()).toBe(theirs)
      expect(night.push).toMatchObject({ pending: 1 })
      expect(night.push.lastError).toMatch(/stale info|rejected/)
    })

    test('keeps the commit when the push fails, says so, and lists that night again with the next', async () => {
      const fixture = useFixture()
      const { remote, vars } = await nightOn(fixture)
      await fixture.ok(write(IARA, 'pushed night', 'a.md', '0\n'), vars)
      await fixture.ok(nightlyBackup, vars)
      await fixture.ok(write(IARA, 'failed night', 'a.md', '1\n'), vars)
      const nowhere = {
        ...vars,
        FILMES_DATA_REMOTE: join(fixture.root, 'x.git'),
      }

      const failed = await fixture.ok(nightlyBackup, nowhere)

      expect(failed.commit).not.toBeNull()
      expect(failed.push).toMatchObject({ enabled: true, pending: 1 })
      expect(failed.push.failures).toBeGreaterThanOrEqual(1)
      expect(failed.push.lastError).toMatch(/git push exited with/)

      await fixture.ok(write(BRUNO, 'next night', 'a.md', '2\n'), vars)
      const next = await fixture.ok(nightlyBackup, vars)

      expect(next).toMatchObject({ changes: 2, push: { pending: 0 } })
      const body = remoteLog(remote)[0]!
      expect(body).toContain('Iara: failed night')
      expect(body).toContain('Bruno: next night')
      expect(body).not.toContain('pushed night')
    })

    test('needs filmes-dados to be a git repository', async () => {
      const fixture = useFixture()
      const vars: Vars = {
        FILMES_DATA_STORE: 'sqlite',
        FILMES_USERS_DB: join(fixture.root, 'night-users.sqlite'),
        FILMES_BACKUPS: join(fixture.root, 'backups'),
      }

      const error = errorOf(await fixture.run(nightlyBackup, vars))

      expect(error.code).toBe('missing_data')
    })

    test('needs the sqlite store', async () => {
      const fixture = useFixture()

      const error = errorOf(
        await fixture.run(nightlyBackup, {
          FILMES_DATA_STORE: 'git',
          FILMES_BACKUPS: join(fixture.root, 'backups'),
        }),
      )

      expect(error.code).toBe('invalid_usage')
    })
  })

  describe('the nightly copies of users.sqlite', () => {
    test('keeps the 7 newest days and the newest copy of the 4 weeks before them', async () => {
      const fixture = useFixture()
      const { backups, vars } = await nightOn(fixture)
      mkdirSync(backups, { recursive: true })
      for (let day = 1; day <= 19; day++)
        writeFileSync(
          join(backups, `users-2026-11-${String(day).padStart(2, '0')}.sqlite`),
          'old',
        )
      for (let day = 10; day <= 31; day++)
        writeFileSync(join(backups, `users-2026-10-${day}.sqlite`), 'old')
      writeFileSync(join(backups, 'notes.txt'), 'not a copy')

      const night = await fixture.ok(nightlyBackup, {
        ...vars,
        FILMES_HOJE: '2026-11-20',
      })

      expect(readdirSync(backups).sort()).toEqual([
        'notes.txt',
        // The newest copy of each week (from Monday) before the seven days.
        'users-2026-10-25.sqlite',
        'users-2026-11-01.sqlite',
        'users-2026-11-08.sqlite',
        'users-2026-11-13.sqlite',
        // The seven newest.
        'users-2026-11-14.sqlite',
        'users-2026-11-15.sqlite',
        'users-2026-11-16.sqlite',
        'users-2026-11-17.sqlite',
        'users-2026-11-18.sqlite',
        'users-2026-11-19.sqlite',
        'users-2026-11-20.sqlite',
      ])
      expect(night.backup).toBe(join(backups, 'users-2026-11-20.sqlite'))
      expect(night.removed).toHaveLength(42 - 11)
      const copy = new DatabaseSync(night.backup, { readOnly: true })
      try {
        const row = copy.prepare('SELECT count(*) AS n FROM documents').get()
        expect(Number(row?.['n'])).toBeGreaterThan(0)
      } finally {
        copy.close()
      }
    })
  })

  describe('the age of the copies', () => {
    test('none is kept 30 days or more, whatever the rotation would keep', async () => {
      const fixture = useFixture()
      const { backups, vars } = await nightOn(fixture)
      mkdirSync(backups, { recursive: true })
      // The job failed for weeks: the 7 newest copies reach back to October.
      for (const date of [
        '2026-10-01',
        '2026-10-20',
        '2026-10-21',
        '2026-10-22',
        '2026-10-23',
        '2026-10-24',
      ])
        writeFileSync(join(backups, `users-${date}.sqlite`), 'old')

      const night = await fixture.ok(nightlyBackup, vars)

      expect(readdirSync(backups).sort()).toEqual([
        'users-2026-10-22.sqlite',
        'users-2026-10-23.sqlite',
        'users-2026-10-24.sqlite',
        'users-2026-11-20.sqlite',
      ])
      expect(night.removed).toEqual([
        'users-2026-10-21.sqlite',
        'users-2026-10-20.sqlite',
        'users-2026-10-01.sqlite',
      ])
    })
  })

  describe('when the nightly runs', () => {
    const at = (iso: string) => Date.parse(iso)

    const HOUR = 3_600_000

    test('waits for the next 04:00 in São Paulo', () => {
      expect(nightlyDelay(at('2026-11-20T03:00:00-03:00'))).toBe(HOUR)
      expect(nightlyDelay(at('2026-11-20T05:00:00-03:00'))).toBe(23 * HOUR)
      expect(nightlyDelay(at('2026-11-20T23:30:00-03:00'))).toBe(4.5 * HOUR)
    })

    test('at 04:00 sharp, waits for the next day', () => {
      expect(nightlyDelay(at('2026-11-20T04:00:00-03:00'))).toBe(24 * HOUR)
    })

    test('the wait for 04:00 does not keep the process up once its work ends (#483)', () => {
      const fixture = useFixture()
      const vars = {
        ...fixture.vars,
        FILMES_DATA_STORE: 'sqlite',
        FILMES_USERS_DB: join(fixture.root, 'waiting-users.sqlite'),
        FILMES_BACKUPS: join(fixture.root, 'waiting-backups'),
      }
      const index = join(import.meta.dirname, '../../src/index.ts')
      // An app's process after its server closed: the engine is never
      // disposed, and only the nightly schedule is left.
      const script = [
        `import { makeEngine, storeAnswers } from ${JSON.stringify(index)}`,
        'const engine = makeEngine(JSON.parse(process.env.ENGINE_VARS))',
        'process.stdout.write(String((await engine.run(storeAnswers)).exitCode))',
      ].join('\n')

      const child = spawnSync(
        process.execPath,
        ['--input-type=module', '-e', script],
        {
          env: { ...process.env, ENGINE_VARS: JSON.stringify(vars) },
          encoding: 'utf8',
          timeout: 20_000,
        },
      )

      expect(child.stdout.trim()).toBe('0')
      expect(child.status).toBe(0)
    })
  })
})
