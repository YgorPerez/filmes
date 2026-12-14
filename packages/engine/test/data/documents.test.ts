import { join } from 'node:path'
import { expect, test, describe } from 'vite-plus/test'
import {
  allDocuments,
  type StoredDocument,
  writeDocuments,
  DataStore,
  ENGINE_AUTHOR,
  type DataStoreShape,
} from '../../src/index.ts'
import { useFixture, onSqlite } from '../fixture.ts'
import { Effect } from 'effect'

// Documents

// Every document of a store, and a set of them into an empty users.sqlite
// (#1005, `pnpm anon:copy`): the fixture's documents read through one
// store come out the same through the other, and a store that already has
// documents refuses them.

test('the documents of one store go into an empty users.sqlite as they are', async () => {
  const fixture = useFixture()
  const documents = await fixture.ok(allDocuments)
  expect(documents.map((d) => d.path)).toContain('people/bruno.md')

  const copy = {
    FILMES_DATA_STORE: 'sqlite',
    FILMES_USERS_DB: join(fixture.root, 'copy-users.sqlite'),
  }
  expect(await fixture.ok(writeDocuments(documents, 'a copy'), copy)).toBe(
    documents.length,
  )
  const copied: StoredDocument[] = await fixture.ok(allDocuments, copy)
  expect(copied.map((d) => [d.path, Buffer.from(d.body).toString()])).toEqual(
    documents.map((d) => [d.path, Buffer.from(d.body).toString()]),
  )

  const again = await fixture.run(writeDocuments(documents, 'again'), copy)
  expect(again.exitCode).toBe(2)
  const git = await fixture.run(writeDocuments(documents, 'git'), {
    FILMES_DATA_STORE: 'git',
  })
  expect(git.exitCode).toBe(2)
})

// Data store

// The DataStore over the fixture's filmes-dados: documents by their
// relative path, through the engine's own layer.

const store = <A, E>(use: (s: DataStoreShape) => Effect.Effect<A, E>) =>
  Effect.flatMap(DataStore, use)

describe('DataStore', () => {
  test('reads a Pessoa by her path in filmes-dados', async () => {
    const fixture = useFixture()
    const text = await fixture.ok(store((s) => s.read('people/bruno.md')))
    expect(text).toBe(fixture.docs.read('people/bruno.md'))
  })

  test('a path with no document reads as null', async () => {
    const fixture = useFixture()
    expect(await fixture.ok(store((s) => s.read('people/ninguem.md')))).toBe(
      null,
    )
  })

  test('lists the documents under a prefix, by relative path', async () => {
    const fixture = useFixture()
    const people = await fixture.ok(store((s) => s.list('people')))
    expect(people).toContain('people/bruno.md')
    expect(people.every((path) => path.startsWith('people/'))).toBe(true)
    expect(await fixture.ok(store((s) => s.list('nada-aqui')))).toEqual([])
  })

  test('writes text and bytes, creating the folder, and removes them', async () => {
    const fixture = useFixture()
    const bytes = new Uint8Array([0, 159, 146, 150])
    await fixture.ok(
      store((s) =>
        s.transaction({ author: ENGINE_AUTHOR, message: 'scratch' }, () =>
          Effect.gen(function* () {
            yield* s.write('scratch/a.md', 'olá\n')
            yield* s.write('imports/zed/b.bin', bytes)
          }),
        ),
      ),
    )
    expect(fixture.docs.read('scratch/a.md')).toBe('olá\n')
    expect(
      await fixture.ok(store((s) => s.readBytes('imports/zed/b.bin'))),
    ).toEqual(bytes)
    await fixture.ok(store((s) => s.remove('scratch/a.md')))
    expect(fixture.docs.exists('scratch/a.md')).toBe(false)
    await fixture.ok(store((s) => s.remove('scratch/a.md')))
  })

  test('a path that leaves filmes-dados is invalid_usage', async () => {
    const fixture = useFixture()
    for (const path of ['../fora.md', '/etc/passwd', 'people/../../x'])
      expect(await fixture.run(store((s) => s.read(path)))).toMatchObject({
        output: { error: { code: 'invalid_usage' } },
      })
  })

  test.skipIf(onSqlite)(
    'without FILMES_DADOS, a read is missing_config',
    async () => {
      const fixture = useFixture()
      const outcome = await fixture.run(
        store((s) => s.read('people/bruno.md')),
        { FILMES_DADOS: undefined },
      )
      expect(outcome).toMatchObject({
        output: { error: { code: 'missing_config' } },
      })
    },
  )
})
