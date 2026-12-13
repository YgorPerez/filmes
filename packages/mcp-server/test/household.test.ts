// The `household` tool (#485): the Casas of the Dono, through an SDK client
// on the engine fixture.
import assert from 'node:assert/strict'
import { describe, test } from 'vite-plus/test'
import { setHouseholdDefaults } from '@filmes/engine'
import { useFixture } from '../../engine/test/fixture.ts'
import { RECORDINGS } from '../../engine/test/sources/support.ts'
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
          defaults: {},
          services: [],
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

  test('recommend with household opens the Session with its members and defaults, the request winning', async () => {
    const fixture = useFixture()
    await fixture.ok(
      setHouseholdDefaults({
        household: 'casa-do-bruno',
        defaults: { moods: ['leve'], noSad: true, maxDuration: 120 },
      }),
      undefined,
      { owner: 'bruno' },
    )
    const c = await connect(fixture, 'bruno')

    const output = await c.ok('recommend', {
      household: 'Casa do Bruno',
      maxDuration: 200,
      count: 3,
    })

    assert.deepEqual(output.attendees, ['bruno', 'iara', 'teo'])
    assert.deepEqual(output.moods, ['leve'])
    const sessions = await c.ok('open_sessions', {})
    assert.equal(sessions.sessions[0].id, output.session.id)
    const outsider = await connect(fixture, 'vera')
    assert.deepEqual(
      (await outsider.error('recommend', { household: 'casa-do-bruno' })).error
        .code,
      'unknown_household',
    )
    assert.equal(
      (await c.error('recommend', { count: 3 })).error.code,
      'invalid_usage',
    )
  })

  test('lists the services of Brazil and sets the Casa’s', async () => {
    const c = await connect(useFixture(), 'bruno', {
      FILMES_TMDB_CHAVE: 'chave-de-teste',
      FILMES_GRAVACOES: RECORDINGS,
    })
    const { services } = await c.ok('household', { action: 'services' })
    assert.deepEqual(services.slice(0, 2), [
      {
        id: 8,
        name: 'Netflix',
        logo: 'https://image.tmdb.org/t/p/w92/lOgO8.jpg',
        aliases: [1796],
      },
      {
        id: 119,
        name: 'Amazon Prime Video',
        logo: 'https://image.tmdb.org/t/p/w92/lOgO119.jpg',
        aliases: [],
      },
    ])
    const set = await c.ok('household', {
      action: 'set_services',
      household: 'casa-do-bruno',
      services: [8, 307],
    })
    assert.deepEqual(set.services, [8, 307])
    assert.deepEqual(
      (await c.ok('household', { action: 'read', household: 'casa-do-bruno' }))
        .services,
      [8, 307],
    )
    const refused = await c.error('household', {
      action: 'set_services',
      household: 'casa-do-bruno',
      services: [9999],
    })
    assert.equal(refused.error.code, 'invalid_usage')
    assert.equal(
      (
        await c.error('household', {
          action: 'set_services',
          household: 'casa-do-bruno',
        })
      ).error.message,
      'set_services precisa de services',
    )
  })

  test('the Progresso da Casa: marks a show "pela Casa", reads it and undoes it (#526)', async () => {
    const c = await connect(useFixture(), 'bruno')
    const marked = await c.ok('household', {
      action: 'mark_episodes',
      household: 'casa-do-bruno',
      show: 'tt9050701',
      upTo: 'tt9050712',
    })
    assert.deepEqual(
      marked.marked.map((e: { code: string }) => e.code),
      ['T1E1', 'T1E2'],
    )
    const read = await c.ok('household', {
      action: 'progress',
      household: 'casa-do-bruno',
    })
    assert.equal(read.shows[0].next.code, 'T2E1')
    assert.equal(read.shows[0].by, 'bruno')
    const undone = await c.ok('household', {
      action: 'unmark_episodes',
      household: 'casa-do-bruno',
      show: 'tt9050701',
      episodes: ['tt9050711', 'tt9050712'],
    })
    assert.equal(undone.progress, null)
    assert.equal(
      (
        await c.error('household', {
          action: 'mark_episodes',
          household: 'casa-do-bruno',
          show: 'tt9050701',
        })
      ).error.message,
      'mark_episodes precisa de show e upTo',
    )
  })
})
