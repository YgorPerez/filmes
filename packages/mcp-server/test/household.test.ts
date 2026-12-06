// The `household` tool (#485): the Casas of the Dono, through an SDK client
// on the engine fixture.
import assert from 'node:assert/strict'
import { describe, test } from 'vite-plus/test'
import { useFixture } from '../../engine/test/fixture.ts'
import { connect } from './connect.ts'

describe('household', () => {
  test('lists, reads, creates and changes the members of a Casa', async () => {
    const c = await connect(useFixture(), 'bruno')

    assert.deepEqual(await c.ok('household', { action: 'list' }), {
      households: [
        {
          household: 'casa-do-bruno',
          name: 'Casa do Bruno',
          members: ['bruno', 'iara', 'teo'],
          createdBy: 'bruno',
          createdOn: '2026-11-01',
        },
      ],
    })
    const created = await c.ok('household', {
      action: 'create',
      name: 'Cinema da Iara',
      members: ['iara'],
    })
    assert.deepEqual(created.members, ['bruno', 'iara'])
    const added = await c.ok('household', {
      action: 'add_member',
      household: 'cinema-da-iara',
      person: 'Vera',
    })
    assert.deepEqual(added.members, ['bruno', 'iara', 'vera'])
    const removed = await c.ok('household', {
      action: 'remove_member',
      household: 'cinema-da-iara',
      person: 'iara',
    })
    assert.deepEqual(removed.members, ['bruno', 'vera'])
    assert.equal(
      (await c.ok('household', { action: 'read', household: 'cinema-da-iara' }))
        .name,
      'Cinema da Iara',
    )
    assert.deepEqual(
      (
        await c.ok('household', { action: 'list', person: 'iara' })
      ).households.map((h: { name: string }) => h.name),
      ['Casa do Bruno'],
    )
  })

  test('a Dono who is not a member does not find the Casa', async () => {
    const c = await connect(useFixture(), 'vera')
    assert.deepEqual(await c.ok('household', { action: 'list' }), {
      households: [],
    })
    assert.equal(
      (
        await c.error('household', {
          action: 'read',
          household: 'casa-do-bruno',
        })
      ).error.code,
      'unknown_household',
    )
    assert.equal(
      (
        await c.error('household', {
          action: 'add_member',
          household: 'casa-do-bruno',
        })
      ).error.code,
      'invalid_usage',
    )
  })
})
