// Sagas (#1489): `search_sagas` lists or searches them, `saga_films` gives
// one saga's films with what a Pessoa has seen, and `record_seen` records
// the ones she picked with the saga as the Fonte.

import assert from 'node:assert/strict'
import { describe, test } from 'vite-plus/test'
import { useFixture } from '../../engine/test/fixture.ts'
import { connect } from './connect.ts'

describe('sagas', () => {
  test('search, list the films, record the seen ones', async () => {
    const { ok } = await connect(useFixture())

    const found = await ok('search_sagas', { query: 'cais' })
    assert.deepEqual(
      found.sagas.map((s: { id: string }) => s.id),
      ['Q9016501'],
    )
    await ok('record_seen', {
      person: 'teo',
      films: [{ film: 'tt9016501' }],
      saga: 'Q9016501',
    })
    const saga = await ok('saga_films', { saga: 'Q9016501', person: 'teo' })
    assert.deepEqual(
      saga.films.map((f: { title: string; seen: boolean }) => [
        f.title,
        f.seen,
      ]),
      [
        ['Cais', true],
        ['Cais 2', false],
        ['Cais 3', false],
        ['Cais: Origens', false],
      ],
    )
    const view = await ok('person', { action: 'view', person: 'teo' })
    assert.ok(
      view.seen.some(
        (s: { film: string; source: string }) =>
          s.film === 'tt9016501' && s.source === 'saga Trilogia do Cais',
      ),
    )
  })
})
