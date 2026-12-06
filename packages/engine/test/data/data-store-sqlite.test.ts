// The DataStore over users.sqlite (`FILMES_DATA_STORE=sqlite`, #465): the
// same documents as the git store, a `changes` row per transaction, WAL,
// and the user store committed before the derived database.

import { existsSync } from 'node:fs'
import { join } from 'node:path'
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
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'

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
      query(fixture.database, "SELECT nome FROM pessoas WHERE slug = 'bruno'"),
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
