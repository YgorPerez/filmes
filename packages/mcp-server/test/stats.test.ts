// The `stats` tool (#619, map #586): the Estatísticas of a Pessoa or of a
// group of Presentes, as the engine computes them, through an SDK client on
// the engine fixture. Bruno's totals are counted by hand in
// tests/fixture/LEIAME.md ("Estatísticas").
import assert from 'node:assert/strict'
import { describe, test } from 'vite-plus/test'
import { useFixture } from '../../engine/test/fixture.ts'
import { connect } from './connect.ts'

describe('stats', () => {
  test("a Pessoa's totals, all time", async () => {
    const { ok } = await connect(useFixture(), 'bruno')

    const stats = await ok('stats', { person: 'dono' })

    assert.equal(stats.person, 'bruno')
    assert.equal(stats.period, 'all')
    assert.deepEqual(stats.totals, {
      films: 11,
      minutes: 1186,
      withoutDuration: 0,
      directors: 5,
      countries: 2,
    })
    // Every section the engine has comes along, not a list kept here.
    assert.ok(stats.ratings && stats.decades && stats.calendar)
  })

  test('a year picks her Assistidas of that year', async () => {
    const { ok } = await connect(useFixture(), 'bruno')

    const stats = await ok('stats', { person: 'bruno', period: 1900 })

    assert.deepEqual(stats.period, { year: 1900 })
    assert.equal(stats.totals.films, 0)
  })

  test('a group: the Sessions they shared', async () => {
    const { ok } = await connect(useFixture(), 'bruno')
    await ok('recommend', { attendees: ['dono', 'iara'] })
    await ok('recommend', { attendees: ['dono', 'teo'] })

    const stats = await ok('stats', { people: ['dono', 'iara'] })

    assert.deepEqual(stats.people, ['bruno', 'iara'])
    assert.equal(stats.sessions, 1)
    assert.equal(stats.withFeedback, 0)
  })

  test('a Pessoa outside her data is refused', async () => {
    const { error } = await connect(useFixture(), 'bruno')

    const refused = await error('stats', { person: 'ninguem' })

    assert.equal(refused.error.code, 'unknown_person')
  })

  test('asks for a Pessoa or a group, not both', async () => {
    const { error } = await connect(useFixture(), 'bruno')

    for (const args of [{}, { person: 'bruno', people: ['iara'] }])
      assert.equal((await error('stats', args)).error.code, 'invalid_usage')
  })
})
