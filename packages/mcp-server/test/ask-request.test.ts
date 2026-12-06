// Nada agradou? (#549): after two versions in a row with every film
// Trocado, `recommend` and `billboard` carry `askRequest: true`, and the
// instructions tell Claude to ask the Dono about the night before redoing.

import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { useFixture } from '../../engine/test/fixture.ts'
import { connect } from './connect.ts'

const ids = (output: { films: ReadonlyArray<{ id: string }> }) =>
  output.films.map((film) => film.id)

test('recommend and billboard ask for a new request after two all-swapped versions', async () => {
  const { ok } = await connect(useFixture())
  const first = await ok('recommend', { attendees: ['dono'], count: 3 })
  const session = first.session.id
  assert.equal(first.askRequest, undefined)

  const second = await ok('recommend', {
    attendees: ['dono'],
    session,
    swap: ids(first),
  })
  assert.equal(second.askRequest, undefined)
  const third = await ok('recommend', {
    attendees: ['dono'],
    session,
    swap: ids(second),
  })

  assert.equal(third.askRequest, true)
  const shown = await ok('billboard', { session })
  assert.equal(shown.askRequest, true)
})
