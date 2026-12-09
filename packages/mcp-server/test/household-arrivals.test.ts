// The Chegou (#1176) through the `household` tool: what arrived on the
// Serviços of the Dono's Casas. The check that fills it is the engine's
// (`packages/engine/test/households/arrivals.test.ts`).
import assert from 'node:assert/strict'
import { describe, test } from 'vite-plus/test'
import { useFixture } from '../../engine/test/fixture.ts'
import { connect } from './connect.ts'

describe('household arrivals', () => {
  test('gives the page of the Dono and how many of her Casas have Serviços', async () => {
    const c = await connect(useFixture(), 'bruno')

    const page = await c.ok('household', { action: 'arrivals' })

    assert.deepEqual(page.items, [])
    assert.equal(page.next, null)
    assert.equal(page.households >= 1, true)
    assert.deepEqual(
      await c.ok('household', {
        action: 'arrivals',
        household: 'casa-do-bruno',
      }),
      page,
    )
  })

  test('a Casa that is not hers does not exist', async () => {
    const c = await connect(useFixture(), 'bruno')

    const refused = await c.call('household', {
      action: 'arrivals',
      household: 'casa-de-ninguem',
    })

    assert.equal(refused.isError, true)
  })
})
