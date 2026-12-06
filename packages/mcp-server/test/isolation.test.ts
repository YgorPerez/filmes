// Account isolation on the MCP (#516): the token's Pessoa stands for her
// Conta, which sees only her own Pessoas and Sessions.

import assert from 'node:assert/strict'
import { personCreate, recommendSession, signIn } from '@filmes/engine'
import { describe, test } from 'vite-plus/test'
import { useFixture, type Fixture } from '../../engine/test/fixture.ts'
import { connect } from './connect.ts'

const signUp = async (fixture: Fixture, sub: string, name: string) => {
  const result = await fixture.ok(
    signIn({ sub, email: `${sub}@example.org`, name }),
  )
  assert.equal(result.kind, 'account')
  return result.kind === 'account' ? result.login.person : ''
}

describe('account isolation', () => {
  test('a Conta reaches none of another Conta’s Pessoas and Sessions', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const author = { name: 'Ana', email: 'ana@example.org' }
    await fixture.ok(personCreate({ name: 'Caio', author }), {}, { owner: ana })
    const opened = await fixture.ok(
      recommendSession({ attendees: ['ana', 'caio'], count: 3 }),
      {},
      { owner: ana },
    )
    const beto = await signUp(fixture, 'beto', 'Beto')

    const as = await connect(fixture, beto)

    assert.deepEqual((await as.ok('open_sessions')).sessions, [])
    assert.equal(
      (await as.error('person', { action: 'view', person: 'caio' })).error.code,
      'unknown_person',
    )
    assert.equal(
      (await as.error('billboard', { session: opened.session.id })).error.code,
      'unknown_session',
    )
    const own = await connect(fixture, ana)
    assert.deepEqual(
      (await own.ok('open_sessions')).sessions.map((s: { id: string }) => s.id),
      [opened.session.id],
    )
  })
})
