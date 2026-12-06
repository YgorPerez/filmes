// Account isolation on the MCP (#516): the token's Pessoa stands for her
// Conta, which sees only her own Pessoas and Sessions.

import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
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

describe('the server of a Conta (#524)', () => {
  test('runs every tool as the Conta it is given', async () => {
    const fixture = useFixture()
    const ana = await fixture.ok(
      signIn({ sub: 'ana', email: 'ana@example.org', name: 'Ana' }),
    )
    assert.equal(ana.kind, 'account')
    if (ana.kind !== 'account') return
    const author = { name: 'Ana', email: 'ana@example.org' }
    await fixture.ok(
      personCreate({ name: 'Caio', author }),
      {},
      { account: ana.account },
    )
    const opened = await fixture.ok(
      recommendSession({ attendees: ['ana', 'caio'], count: 3 }),
      {},
      { account: ana.account },
    )
    const beto = await fixture.ok(
      signIn({ sub: 'beto', email: 'beto@example.org', name: 'Beto' }),
    )
    assert.equal(beto.kind, 'account')
    if (beto.kind !== 'account') return

    const as = await connect(
      fixture,
      beto.login.person,
      {},
      {
        account: beto.account,
      },
    )

    for (const person of ['ana', 'caio'])
      assert.equal(
        (await as.error('person', { action: 'view', person })).error.code,
        'unknown_person',
      )
    assert.equal(
      (await as.error('recommend', { attendees: ['caio'], count: 3 })).error
        .code,
      'unknown_person',
    )
    assert.equal(
      (await as.error('billboard', { session: opened.session.id })).error.code,
      'unknown_session',
    )
    assert.deepEqual((await as.ok('open_sessions')).sessions, [])
    const own = await connect(
      fixture,
      ana.login.person,
      {},
      {
        account: ana.account,
      },
    )
    assert.equal(
      (await own.ok('person', { action: 'view', person: 'caio' })).person,
      'caio',
    )
  })

  test('a Conta that is gone sees no Pessoa, not even the token’s', async () => {
    const fixture = useFixture()
    await fixture.ok(
      signIn({ sub: 'ana', email: 'ana@example.org', name: 'Ana' }),
    )

    const as = await connect(
      fixture,
      'bruno',
      {},
      { account: 'no-such-account' },
    )

    assert.equal(
      (await as.error('person', { action: 'view', person: 'bruno' })).error
        .code,
      'unknown_person',
    )
  })

  test('meets the Conta’s quotas of #527 on a tool call', async () => {
    const fixture = useFixture()
    const limits = join(fixture.config, 'limits.toml')
    writeFileSync(
      limits,
      readFileSync(limits, 'utf8').replace(/^people = \d+/m, 'people = 1'),
    )
    const ana = await fixture.ok(
      signIn({ sub: 'ana', email: 'ana@example.org', name: 'Ana' }),
    )
    assert.equal(ana.kind, 'account')
    if (ana.kind !== 'account') return

    const as = await connect(
      fixture,
      ana.login.person,
      {},
      { account: ana.account },
    )

    await as.ok('person', { action: 'create', name: 'Caio' })
    assert.equal(
      (await as.error('person', { action: 'create', name: 'Duda' })).error.code,
      'quota_exceeded',
    )
  })
})
