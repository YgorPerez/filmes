// Já vi em lote (#542): `record_seen` records many Já vistos of one Pessoa
// in one call, and `recommend` and `billboard` point to it with the Quem já
// viu? list when a Presente is below the Nota minimum.

import assert from 'node:assert/strict'
import { describe, test } from 'vite-plus/test'
import { useFixture, type Fixture } from '../../engine/test/fixture.ts'
import { weightsWith } from '../../engine/test/recommendation/support.ts'
import { connect } from './connect.ts'

// Bruno has 11 Notas: with a minimum of 10 he has his own scale, and Teo,
// with none, is below it.
const own = (fixture: Fixture) =>
  weightsWith(fixture, 'min_ratings = 20', 'min_ratings = 10')

describe('record_seen', () => {
  test('records every film of the list as a Já visto of the Pessoa', async () => {
    const { ok } = await connect(useFixture())

    const output = await ok('record_seen', {
      person: 'teo',
      films: [
        { film: 'tt9000601', rating: 8 },
        { film: 'tt9000602' },
        { film: 'tt9000701' },
      ],
    })

    assert.deepEqual(output, { person: 'teo', added: 3 })
    const view = await ok('person', { action: 'view', person: 'teo' })
    const seen = view.seen.filter(
      (s: { source: string }) => s.source === 'Quem já viu?',
    )
    assert.deepEqual(
      seen.map((s: { film: string; rating: number | null }) => [
        s.film,
        s.rating,
      ]),
      [
        ['tt9000601', 4],
        ['tt9000602', null],
        ['tt9000701', null],
      ],
    )
  })

  test('a Nota off the scale records nothing', async () => {
    const { error } = await connect(useFixture())

    const output = await error('record_seen', {
      person: 'teo',
      films: [{ film: 'tt9000601', rating: 11 }],
    })

    assert.equal(output.error.code, 'invalid_usage')
  })
})

describe('the Quem já viu? list', () => {
  test('recommend and billboard bring it for the Presente below the Nota minimum', async () => {
    const fixture = useFixture()
    const { ok } = await connect(fixture, 'bruno', own(fixture))

    const output = await ok('recommend', { attendees: ['dono', 'teo'] })

    assert.equal(output.seenCheck.session, output.session.id)
    assert.deepEqual(
      output.seenCheck.people.map((p: { person: string }) => p.person),
      ['teo'],
    )
    const [teo] = output.seenCheck.people
    assert.ok(teo.films.length > 0 && teo.films.length <= 30)
    assert.deepEqual(Object.keys(teo.films[0]).sort(), [
      'id',
      'poster',
      'title',
      'year',
    ])
    const shown = await ok('billboard', { session: output.session.id })
    assert.deepEqual(shown.seenCheck, output.seenCheck)
  })

  test('nobody below the minimum, no list', async () => {
    const fixture = useFixture()
    const { ok } = await connect(fixture, 'bruno', own(fixture))

    const output = await ok('recommend', { attendees: ['dono'] })

    assert.equal(output.seenCheck, undefined)
    const shown = await ok('billboard', { session: output.session.id })
    assert.equal(shown.seenCheck, undefined)
  })
})
