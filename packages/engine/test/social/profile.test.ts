// The public Perfil (#591, map #459, ADR 0012): a Pessoa with her own Conta
// (`self`) has one, public by default; a guest, a kid, a Pessoa without a
// Conta and one who turned it off answer `not_found`, as an unknown handle.
// The e-mail never comes out.

import { describe, expect, test } from 'vite-plus/test'
import {
  joinSession,
  personCreate,
  publicProfile,
  recommendSession,
  setProfilePublic,
  signIn,
  type RunOptions,
} from '../../src/index.ts'
import { FIXTURE_TODAY, useFixture, type Fixture } from '../fixture.ts'

const AUTHOR = { name: 'Teste', email: 'teste@example.org' }

/** A new Conta and her own Pessoa. */
const signUp = async (fixture: Fixture, sub: string, name: string) => {
  const result = await fixture.ok(
    signIn({ sub, email: `${sub}@example.org`, name }),
  )
  if (result.kind !== 'account') throw new Error('no account')
  const as: RunOptions = { account: result.account, owner: result.login.person }
  return { person: result.login.person, as }
}

/** `ok`, or the error's code. */
const codeOf = async (outcome: ReturnType<Fixture['run']>) => {
  const done = await outcome
  return done.exitCode === 0 ? 'ok' : done.output.error.code
}

describe('the public Perfil', () => {
  test('a claimed Pessoa’s Perfil is seen by anyone, without her e-mail', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')

    const outcome = await fixture.run(
      publicProfile({ handle: ana.person, viewer: null }),
    )

    expect(outcome).toEqual({
      exitCode: 0,
      output: {
        handle: 'ana',
        name: 'Ana',
        memberSince: FIXTURE_TODAY,
        public: true,
        counts: { diary: 0, lists: 0, followers: 0, following: 0 },
      },
    })
    expect(JSON.stringify(outcome)).not.toContain('@')
  })

  test('another Conta sees it too, though it keeps none of her', async () => {
    const fixture = useFixture()
    await signUp(fixture, 'ana', 'Ana')
    const beto = await signUp(fixture, 'beto', 'Beto')

    const profile = await fixture.ok(
      publicProfile({ handle: 'ana', viewer: beto.person }),
      {},
      beto.as,
    )

    expect(profile.name).toBe('Ana')
  })

  test('a guest, a kid, a Pessoa without a Conta and an unknown handle are not found', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    // A kid is a Pessoa her parent's Conta creates and keeps.
    await fixture.ok(personCreate({ name: 'Lia', author: AUTHOR }), {}, ana.as)
    const opened = await fixture.ok(
      recommendSession({ attendees: ['ana', 'lia'], count: 3 }),
      {},
      ana.as,
    )
    const guest = await fixture.ok(
      joinSession({ session: opened.session.id, name: 'Marina' }),
    )

    // Bruno is a Pessoa of the fixture with no Conta.
    for (const handle of ['lia', guest.person, 'bruno', 'ninguem', '../ana'])
      expect(
        await codeOf(
          fixture.run(publicProfile({ handle, viewer: 'ana' }), {}, ana.as),
        ),
      ).toBe('not_found')
  })

  test('turned off, it is not found by others and still seen by her', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')

    const changed = await fixture.ok(
      setProfilePublic({ person: 'ana', public: false, author: AUTHOR }),
      {},
      ana.as,
    )

    expect(changed).toEqual({ person: 'ana', public: false, new: true })
    expect(fixture.docs.read('people/ana.md')).toContain(
      '\nprofile: {public: false}\n',
    )
    // A fresh engine reads it back from the store.
    expect(
      await codeOf(fixture.run(publicProfile({ handle: 'ana', viewer: null }))),
    ).toBe('not_found')
    expect(
      (
        await fixture.ok(
          publicProfile({ handle: 'ana', viewer: 'ana' }),
          {},
          ana.as,
        )
      ).public,
    ).toBe(false)
  })

  test('turned on again, the file loses the switch and the Perfil is back', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    await fixture.ok(
      setProfilePublic({ person: 'ana', public: false }),
      {},
      ana.as,
    )

    const again = await fixture.ok(
      setProfilePublic({ person: 'ana', public: true }),
      {},
      ana.as,
    )
    const same = await fixture.ok(
      setProfilePublic({ person: 'ana', public: true }),
      {},
      ana.as,
    )

    expect(again.new).toBe(true)
    expect(same.new).toBe(false)
    expect(fixture.docs.read('people/ana.md')).not.toContain('profile:')
    expect(
      await codeOf(fixture.run(publicProfile({ handle: 'ana', viewer: null }))),
    ).toBe('ok')
  })

  test('only her own Conta turns it on or off, not a keeper', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    await fixture.ok(personCreate({ name: 'Lia', author: AUTHOR }), {}, ana.as)

    const outcome = await fixture.run(
      setProfilePublic({ person: 'lia', public: false }),
      {},
      ana.as,
    )

    expect(outcome).toMatchObject({
      exitCode: 2,
      output: { error: { code: 'invalid_usage', reason: 'not_self' } },
    })
  })

  test('a Conta whose Pessoa is gone has no Perfil', async () => {
    const fixture = useFixture()
    await signUp(fixture, 'ana', 'Ana')
    fixture.docs.remove('people/ana.md')

    expect(
      await codeOf(
        fixture.run(publicProfile({ handle: 'ana', viewer: 'ana' })),
      ),
    ).toBe('not_found')
  })
})
