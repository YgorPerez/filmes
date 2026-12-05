// The DataStore over the fixture's filmes-dados: documents by their
// relative path, through the engine's own layer.

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Effect } from 'effect'
import { describe, expect, test } from 'vite-plus/test'
import {
  DataStore,
  ENGINE_AUTHOR,
  type DataStoreShape,
} from '../../src/index.ts'
import { useFixture } from '../fixture.ts'

const store = <A, E>(use: (s: DataStoreShape) => Effect.Effect<A, E>) =>
  Effect.flatMap(DataStore, use)

describe('DataStore', () => {
  test('reads a Pessoa by her path in filmes-dados', async () => {
    const fixture = useFixture()
    const text = await fixture.ok(store((s) => s.read('people/bruno.md')))
    expect(text).toBe(
      readFileSync(join(fixture.data, 'people/bruno.md'), 'utf8'),
    )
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
    expect(readFileSync(join(fixture.data, 'scratch/a.md'), 'utf8')).toBe(
      'olá\n',
    )
    expect(
      await fixture.ok(store((s) => s.readBytes('imports/zed/b.bin'))),
    ).toEqual(bytes)
    await fixture.ok(store((s) => s.remove('scratch/a.md')))
    expect(existsSync(join(fixture.data, 'scratch/a.md'))).toBe(false)
    await fixture.ok(store((s) => s.remove('scratch/a.md')))
  })

  test('a path that leaves filmes-dados is invalid_usage', async () => {
    const fixture = useFixture()
    for (const path of ['../fora.md', '/etc/passwd', 'people/../../x'])
      expect(await fixture.run(store((s) => s.read(path)))).toMatchObject({
        output: { error: { code: 'invalid_usage' } },
      })
  })

  test('without FILMES_DADOS, a read is missing_config', async () => {
    const fixture = useFixture()
    const outcome = await fixture.run(
      store((s) => s.read('people/bruno.md')),
      { FILMES_DADOS: undefined },
    )
    expect(outcome).toMatchObject({
      output: { error: { code: 'missing_config' } },
    })
  })
})
