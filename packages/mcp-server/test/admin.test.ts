// The admin tools (#110): `consult` (the old servidor.test's two cases),
// only for a Pessoa with `admin: true`, and the edge's admin option.
// `evaluate` is in admin-evaluate.test.ts.
import assert from 'node:assert/strict'
import { describe, test } from 'vite-plus/test'
import { ADMIN_ONLY } from '../src/server.ts'
import { doc, useFixture, type Fixture } from '../../engine/test/fixture.ts'
import { connect } from './connect.ts'

/** Gives the Pessoa `admin: true` in her file. */
const makeAdmin = (fixture: Fixture, slug: string) => {
  const file = doc('people', `${slug}.md`)
  fixture.docs.write(
    file,
    fixture.docs.read(file).replace(/^---\n/, '---\nadmin: true\n'),
  )
}

describe('consult', () => {
  test('runs a SELECT for an admin and refuses a write', async () => {
    const fixture = useFixture()
    makeAdmin(fixture, 'bruno')
    const c = await connect(fixture, 'bruno')

    assert.deepEqual(
      await c.ok('consult', {
        sql: "SELECT titulo FROM filmes WHERE id = 'tt9000101'",
      }),
      { columns: ['titulo'], rows: [['O Farol de Areia']] },
    )
    assert.equal(
      (await c.error('consult', { sql: 'DELETE FROM filmes' })).error.code,
      'read_only',
    )
  })

  test('refuses a Pessoa without admin: true, with a code', async () => {
    const c = await connect(useFixture(), 'bruno')

    const refused = await c.error('consult', { sql: 'SELECT 1' })

    assert.deepEqual(refused, ADMIN_ONLY)
    assert.equal(refused.error.code, 'admin_only')
  })

  test('without a login, asks the Dono of the data', async () => {
    const fixture = useFixture()
    assert.deepEqual(
      await (await connect(fixture)).error('consult', { sql: 'SELECT 1' }),
      ADMIN_ONLY,
    )
    makeAdmin(fixture, 'bruno')
    assert.deepEqual(
      await (await connect(fixture)).ok('consult', { sql: 'SELECT 1 AS n' }),
      { columns: ['n'], rows: [[1]] },
    )
  })

  test('with no Dono in the data and no login, no one is admin', async () => {
    const fixture = useFixture()
    makeAdmin(fixture, 'bruno')
    const bruno = doc('people', 'bruno.md')
    fixture.docs.write(
      bruno,
      fixture.docs.read(bruno).replace(/^owner: true\n/m, ''),
    )

    assert.deepEqual(
      await (await connect(fixture)).error('consult', { sql: 'SELECT 1' }),
      ADMIN_ONLY,
    )
  })

  test('a logged-in Pessoa whose file is gone is no admin', async () => {
    const c = await connect(useFixture(), 'ninguem')

    assert.deepEqual(await c.error('consult', { sql: 'SELECT 1' }), ADMIN_ONLY)
  })
})

describe('the admin option of an edge that knows the Pessoa', () => {
  test('false leaves consult and evaluate out: not listed, not callable', async () => {
    const fixture = useFixture()
    // Her file says admin, but the edge's word is the one that counts.
    makeAdmin(fixture, 'bruno')
    const c = await connect(fixture, 'bruno', {}, { admin: false })

    const names = (await c.client.listTools()).tools.map((t) => t.name)

    assert.ok(names.includes('person'))
    assert.ok(!names.includes('consult'))
    assert.ok(!names.includes('evaluate'))
    await assert.rejects(
      c.call('consult', { sql: 'SELECT 1' }),
      /Tool consult not found/,
    )
  })

  test('true serves them without reading her file', async () => {
    const c = await connect(useFixture(), 'bruno', {}, { admin: true })

    assert.deepEqual(await c.ok('consult', { sql: 'SELECT 1 AS n' }), {
      columns: ['n'],
      rows: [[1]],
    })
  })
})
