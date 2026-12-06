// What the Moderação screens read (#604, map #459): her Bloqueios, with the
// name of each Pessoa, for Meu gosto; the Denúncias with the names of who
// reported and whose the target is, for the admins' queue.

import { describe, expect, test } from 'vite-plus/test'
import {
  block,
  blocking,
  flag,
  flagQueue,
  hide,
  signIn,
  type RunOptions,
} from '../../src/index.ts'
import { FIXTURE_TODAY, useFixture, type Fixture } from '../fixture.ts'

const signUp = async (fixture: Fixture, sub: string, name: string) => {
  const result = await fixture.ok(
    signIn({ sub, email: `${sub}@example.org`, name }),
  )
  if (result.kind !== 'account') throw new Error('no account')
  const as: RunOptions = { account: result.account, owner: result.login.person }
  return { person: result.login.person, as }
}

const makeAdmin = (fixture: Fixture, slug: string) => {
  const path = `people/${slug}.md`
  fixture.docs.write(
    path,
    fixture.docs.read(path).replace(/^---\n/, '---\nadmin: true\n'),
  )
}

const codeOf = async (outcome: ReturnType<Fixture['run']>) => {
  const done = await outcome
  if (done.exitCode === 0) return 'ok'
  const { code, reason } = done.output.error
  return reason === undefined ? code : `${code}/${reason}`
}

describe('blocking', () => {
  test('gives the Pessoas she blocks, by name, since when', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    await signUp(fixture, 'beto', 'Beto')
    await signUp(fixture, 'carla', 'Carla')
    expect(await fixture.ok(blocking, {}, ana.as)).toEqual([])

    await fixture.ok(block({ handle: 'carla' }), {}, ana.as)
    await fixture.ok(block({ handle: 'beto' }), {}, ana.as)

    expect(await fixture.ok(blocking, {}, ana.as)).toEqual([
      { handle: 'beto', name: 'Beto', since: FIXTURE_TODAY },
      { handle: 'carla', name: 'Carla', since: FIXTURE_TODAY },
    ])
    expect(await codeOf(fixture.run(blocking))).toBe('invalid_usage/no_account')
  })
})

describe('flagQueue', () => {
  test('gives the admins the Denúncias with the names, and no one else', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    await signUp(fixture, 'beto', 'Beto')
    const dora = await signUp(fixture, 'dora', 'Dora')
    makeAdmin(fixture, dora.person)
    await fixture.ok(
      flag({ target: 'profile:beto', reason: 'spam', text: 'só links' }),
      {},
      ana.as,
    )

    const open = await fixture.ok(flagQueue({}), {}, dora.as)

    expect(open).toEqual([
      {
        id: '000001',
        reporter: 'ana',
        reporterName: 'Ana',
        target: 'profile:beto',
        owner: 'beto',
        ownerName: 'Beto',
        reason: 'spam',
        text: 'só links',
        on: FIXTURE_TODAY,
        status: 'open',
      },
    ])
    expect(await codeOf(fixture.run(flagQueue({}), {}, ana.as))).toBe(
      'invalid_usage/not_admin',
    )

    await fixture.ok(
      hide({ target: 'profile:beto', reason: 'spam' }),
      {},
      dora.as,
    )
    expect(await fixture.ok(flagQueue({}), {}, dora.as)).toEqual([])
    expect(
      (await fixture.ok(flagQueue({ status: 'resolved' }), {}, dora.as)).map(
        (f) => [f.id, f.resolvedBy],
      ),
    ).toEqual([['000001', dora.person]])
  })
})
