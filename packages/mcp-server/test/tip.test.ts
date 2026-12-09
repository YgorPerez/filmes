// The Dica (#1179): `tip` gives one film to the logged-in Dono outside a
// Session; `after` carries the films already given.

import assert from 'node:assert/strict'
import { describe, test } from 'vite-plus/test'
import { useFixture } from '../../engine/test/fixture.ts'
import { connect } from './connect.ts'

describe('tip', () => {
  test('gives a film with her lines, then “Outra” gives another', async () => {
    const connected = await connect(useFixture())

    const first = await connected.ok('tip', {})
    const again = await connected.ok('tip', {})
    const other = await connected.ok('tip', { after: [first.film.id] })

    assert.equal(first.person, 'bruno')
    assert.match(first.film.id, /^tt\d+$/)
    assert.ok(Array.isArray(first.film.lines))
    assert.deepEqual(again, first)
    assert.notEqual(other.film.id, first.film.id)
    assert.equal(other.left, first.left - 1)
  })

  test('a Casa with no Serviço and no Coleção has no Dica', async () => {
    const connected = await connect(useFixture())

    const none = await connected.ok('tip', { household: 'casa-do-bruno' })
    const refused = await connected.error('tip', { mood: 'azul' })

    assert.equal(none.film, null)
    assert.equal(none.left, 0)
    assert.equal(refused.error.code, 'invalid_usage')
  })
})
