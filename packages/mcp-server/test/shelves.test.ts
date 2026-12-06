// `shelves` (#653): the logged-in Pessoa's Prateleiras, outside a Session,
// each film with her Nota prevista and her strongest lines.
import assert from 'node:assert/strict'
import { describe, test } from 'vite-plus/test'
import { useFixture } from '../../engine/test/fixture.ts'
import { connect } from './connect.ts'

describe('shelves', () => {
  test("gives the logged-in Pessoa's shelves, Para você first", async () => {
    const c = await connect(useFixture(), 'bruno')

    const out = await c.ok('shelves', {})

    assert.equal(out.person, 'bruno')
    assert.equal(out.shelves[0].key, 'for_you')
    assert.equal(out.shelves[0].title, 'Para você')
    assert.equal(out.shelves[0].films.length, 12)
    const [first] = out.shelves[0].films
    assert.deepEqual(Object.keys(first).sort(), [
      'filmLines',
      'id',
      'lines',
      'predicted',
      'title',
      'year',
    ])
    assert.ok(
      out.shelves.some(
        (s: { key: string; mood?: string }) =>
          s.key === 'mood' && s.mood === 'leve',
      ),
    )
  })

  test('names another Pessoa', async () => {
    const c = await connect(useFixture(), 'bruno')

    const out = await c.ok('shelves', { person: 'teo' })

    assert.equal(out.person, 'teo')
  })
})
