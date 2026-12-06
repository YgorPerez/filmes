// Favoritos (#660): `person` favorites sets a Pessoa's up to 4 films, in
// her order, and `view` shows them.
import assert from 'node:assert/strict'
import { describe, test } from 'vite-plus/test'
import { useFixture } from '../../engine/test/fixture.ts'
import { connect } from './connect.ts'

describe('Favoritos', () => {
  test('set by `favorites`, `view` shows them in her order', async () => {
    const { ok } = await connect(useFixture(), 'bruno')

    await ok('person', {
      action: 'favorites',
      person: 'iara',
      films: ['tt9000103', 'tt9000101'],
    })
    const view = await ok('person', { action: 'view', person: 'iara' })

    assert.deepEqual(
      view.favorites.map((f: { film: string }) => f.film),
      ['tt9000103', 'tt9000101'],
    )
  })

  test('a fifth film is refused', async () => {
    const { error } = await connect(useFixture(), 'bruno')

    const failure = await error('person', {
      action: 'favorites',
      person: 'iara',
      films: ['tt9000101', 'tt9000102', 'tt9000103', 'tt9000104', 'tt9001801'],
    })

    assert.equal(failure.error.code, 'invalid_usage')
  })
})
