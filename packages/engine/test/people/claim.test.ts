// Claiming by e-mail (#518, map #458): a Pessoa no Conta is yet, with the
// e-mail a new Google login verified, becomes that Conta's own Pessoa
// (`self`), Dono of herself, with her taste; who kept her stays a keeper
// until she takes one away.

import { describe, expect, test } from 'vite-plus/test'
import {
  accountAccess,
  personKeepers,
  personView,
  readPeople,
  removeKeeper,
  signIn,
  type RunOptions,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'

const google = (sub: string, email: string, name: string | null = null) => ({
  sub,
  email,
  name,
})

const account = async (
  fixture: Fixture,
  identity: ReturnType<typeof google>,
) => {
  const result = await fixture.ok(signIn(identity))
  if (result.kind !== 'account') throw new Error(`no account: ${result.kind}`)
  return result
}

const as = (signed: { account: string; login: { person: string } }) =>
  ({ account: signed.account, owner: signed.login.person }) as RunOptions

const codeOf = async (outcome: ReturnType<Fixture['run']>) => {
  const done = await outcome
  return done.exitCode === 0 ? 'ok' : done.output.error.code
}

describe('claim by e-mail at sign-up', () => {
  test('the Pessoa with the e-mail becomes the new Conta, with her Notas', async () => {
    const fixture = useFixture()
    const people = (await fixture.ok(readPeople)).length
    const before = await fixture.ok(personView('iara'))

    const iara = await account(
      fixture,
      google('g-iara', 'Iara@Example.org', 'Iara Souza'),
    )

    expect(iara).toMatchObject({
      created: false,
      login: { person: 'iara', name: 'Iara', email: 'iara@example.org' },
    })
    expect(await fixture.ok(readPeople)).toHaveLength(people)
    expect(fixture.docs.read('people/iara.md')).toMatch(/^owner: true$/m)
    expect(await fixture.ok(accountAccess(iara.account))).toEqual([
      { person: 'iara', role: 'self' },
    ])
    const after = await fixture.ok(personView('iara'), {}, as(iara))
    expect(after.owner).toBe(true)
    expect(after.ratings).toEqual(before.ratings)
    expect(after.ratings?.length).toBeGreaterThan(0)
    // The next login is the same Conta.
    expect(
      await account(fixture, google('g-iara', 'iara@example.org')),
    ).toMatchObject({ account: iara.account, created: false })
  })

  test('a Pessoa a Conta already is is never claimed again', async () => {
    const fixture = useFixture()
    const iara = await account(fixture, google('g-iara', 'iara@example.org'))
    // A claim cut between users.sqlite and her file: the Conta is hers, the
    // file not yet Dono.
    fixture.docs.write(
      'people/iara.md',
      fixture.docs.read('people/iara.md').replace('owner: true\n', ''),
    )

    expect(
      await fixture.ok(signIn(google('g-other', 'iara@example.org', 'Iara'))),
    ).toEqual({ kind: 'claim' })
    expect(fixture.docs.exists('people/iara-2.md')).toBe(false)
    // Her own next login finishes it.
    expect(
      await account(fixture, google('g-iara', 'iara@example.org')),
    ).toMatchObject({ account: iara.account, login: { person: 'iara' } })
    expect(fixture.docs.read('people/iara.md')).toMatch(/^owner: true$/m)
  })
})

describe('her keepers', () => {
  test('stay after the claim, and she sees them', async () => {
    const fixture = useFixture()
    const bruno = await account(fixture, google('g-bruno', 'bruno@example.org'))
    const iara = await account(fixture, google('g-iara', 'iara@example.org'))

    expect(await codeOf(fixture.run(personView('iara'), {}, as(bruno)))).toBe(
      'ok',
    )
    expect(await fixture.ok(personKeepers('iara'), {}, as(iara))).toEqual([
      { person: 'bruno', name: 'Bruno' },
    ])
  })

  test('removing one takes away that Conta’s access', async () => {
    const fixture = useFixture()
    const bruno = await account(fixture, google('g-bruno', 'bruno@example.org'))
    const iara = await account(fixture, google('g-iara', 'iara@example.org'))

    expect(
      await fixture.ok(
        removeKeeper({ person: 'iara', keeper: 'bruno' }),
        {},
        as(iara),
      ),
    ).toEqual({ removed: true })

    expect(await fixture.ok(personKeepers('iara'), {}, as(iara))).toEqual([])
    expect(await codeOf(fixture.run(personView('iara'), {}, as(bruno)))).toBe(
      'unknown_person',
    )
    expect(
      await fixture.ok(
        removeKeeper({ person: 'iara', keeper: 'bruno' }),
        {},
        as(iara),
      ),
    ).toEqual({ removed: false })
  })

  test('only she sees or removes them', async () => {
    const fixture = useFixture()
    const bruno = await account(fixture, google('g-bruno', 'bruno@example.org'))
    await account(fixture, google('g-iara', 'iara@example.org'))

    expect(
      await codeOf(fixture.run(personKeepers('iara'), {}, as(bruno))),
    ).toBe('invalid_usage')
    expect(
      await codeOf(
        fixture.run(
          removeKeeper({ person: 'iara', keeper: 'bruno' }),
          {},
          as(bruno),
        ),
      ),
    ).toBe('invalid_usage')
    // A run with no Conta, as a script, sees everything.
    expect(await codeOf(fixture.run(personKeepers('iara')))).toBe('ok')
  })
})
