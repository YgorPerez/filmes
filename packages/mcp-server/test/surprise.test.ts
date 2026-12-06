// Surpreenda-me (#652): `surprise` draws one film from the open Session's
// list for the logged-in Dono; `after` carries the films already drawn.

import assert from 'node:assert/strict'
import { describe, test } from 'vite-plus/test'
import { useFixture } from '../../engine/test/fixture.ts'
import { connect } from './connect.ts'

describe('surprise', () => {
  test('draws a film of the list, then “Outro” draws another', async () => {
    const connected = await connect(useFixture())
    const opened = await connected.ok('recommend', {
      attendees: ['dono', 'quim'],
    })
    const session: string = opened.session.id
    const films: string[] = opened.films.map((f: { id: string }) => f.id)

    const first = await connected.ok('surprise', { session })
    assert.ok(films.includes(first.draw.film))
    assert.equal(first.draw.left, films.length - 1)
    const again = await connected.ok('surprise', { session })
    assert.deepEqual(again, first)

    const other = await connected.ok('surprise', {
      session,
      after: [first.draw.film],
    })
    assert.notEqual(other.draw.film, first.draw.film)
    assert.ok(films.includes(other.draw.film))

    const done = await connected.ok('surprise', { session, after: films })
    assert.deepEqual(done, { draw: null })
  })

  test('a Dono who is not among the Presentes is refused', async () => {
    const fixture = useFixture()
    const bruno = await connect(fixture)
    const opened = await bruno.ok('recommend', { attendees: ['dono', 'quim'] })
    const vera = await connect(fixture, 'vera')

    const refused = await vera.error('surprise', { session: opened.session.id })

    assert.equal(refused.error.code, 'invalid_usage')
  })
})
