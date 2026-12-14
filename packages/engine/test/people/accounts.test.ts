// Open sign-up (#497, map #458): a verified Google login is an account in
// users.sqlite, known by Google's `sub`, and Dono of her own Pessoa. The
// fixture's Donos (Bruno, Vera) keep what they had: their first login links
// the account to their Pessoa and keeps every Pessoa of the moment.

import { DatabaseSync } from 'node:sqlite'
import { describe, expect, onTestFinished, test } from 'vite-plus/test'
import {
  accountAccess,
  accountLogin,
  grantAccess,
  makeEngine,
  personRename,
  personCreate,
  personDelete,
  readVisiblePeople,
  readPeople,
  revokeAccess,
  signIn,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'

const google = (sub: string, email: string, name: string | null = null) => ({
  sub,
  email,
  name,
})

/** Signs in and expects an account. */
const account = async (
  fixture: Fixture,
  identity: ReturnType<typeof google>,
) => {
  const result = await fixture.ok(signIn(identity))
  if (result.kind !== 'account') throw new Error(`no account: ${result.kind}`)
  return result
}

describe('sign-up', () => {
  test('a new e-mail gets an account and her own Pessoa, Dono of it', async () => {
    const fixture = useFixture()

    const first = await account(
      fixture,
      google('g-1', 'Nina@Example.org', 'Nina Costa'),
    )

    expect(first).toMatchObject({
      created: true,
      login: {
        person: 'nina-costa',
        name: 'Nina Costa',
        email: 'nina@example.org',
        admin: false,
      },
    })
    expect(fixture.docs.read('people/nina-costa.md')).toMatch(
      /owner: true\nemail: nina@example.org/,
    )
    expect(await fixture.ok(accountAccess(first.account))).toEqual([
      { person: 'nina-costa', role: 'self' },
    ])
    const again = await account(fixture, google('g-1', 'nina@example.org'))
    expect(again).toMatchObject({ account: first.account, created: false })
  })

  test('two names that slug the same get distinct Pessoas', async () => {
    const fixture = useFixture()

    const one = await account(fixture, google('g-1', 'a@example.org', 'Zé'))
    const two = await account(fixture, google('g-2', 'b@example.org', 'Ze'))

    expect(one.login.person).toBe('ze')
    expect(two.login).toMatchObject({ person: 'ze-2', name: 'Ze 2' })
  })

  test('without a name from Google, the Pessoa is named by the e-mail', async () => {
    const fixture = useFixture()

    const created = await account(fixture, google('g-1', 'lia.m@example.org'))

    expect(created.login).toMatchObject({ person: 'lia-m', name: 'Lia M' })
  })

  test('the name from the e-mail drops its dots and underscores and capitalizes', async () => {
    const fixture = useFixture()

    const created = await account(
      fixture,
      google('g-1', 'nova.pessoa__2@example.org'),
    )

    expect(created.login).toMatchObject({
      person: 'nova-pessoa-2',
      name: 'Nova Pessoa 2',
    })
  })

  test('an e-mail changed on Google keeps the account and her Pessoa', async () => {
    const fixture = useFixture()
    const before = await account(
      fixture,
      google('g-1', 'old@example.org', 'Olga'),
    )

    const after = await account(fixture, google('g-1', 'new@example.org'))

    expect(after).toMatchObject({
      account: before.account,
      created: false,
      login: { person: 'olga', email: 'new@example.org' },
    })
    expect(await fixture.ok(accountLogin(before.account))).toMatchObject({
      person: 'olga',
      email: 'new@example.org',
    })
  })
})

describe('the Donos of before sign-up', () => {
  test('a Dono links to her Pessoa and keeps every Pessoa of the moment', async () => {
    const fixture = useFixture()
    const people = (await fixture.ok(readPeople)).map((p) => p.slug)

    const vera = await account(
      fixture,
      google('g-vera', 'vera@example.org', 'Vera Lúcia'),
    )

    expect(vera).toMatchObject({
      created: false,
      login: { person: 'vera', name: 'Vera', email: 'vera@example.org' },
    })
    expect(fixture.docs.exists('people/vera-lucia.md')).toBe(false)
    const access = await fixture.ok(accountAccess(vera.account))
    expect(access).toContainEqual({ person: 'vera', role: 'self' })
    expect(
      access.filter((a) => a.role === 'keeper').map((a) => a.person),
    ).toEqual(people.filter((p) => p !== 'vera').sort())
  })

  test('users.sqlite from before #815 knows its Donos of before sign-up', async () => {
    const fixture = useFixture()
    const people = (await fixture.ok(readPeople)).map((p) => p.slug)
    await account(fixture, google('g-vera', 'vera@example.org'))
    await account(fixture, google('g-ana', 'ana@example.org', 'Ana'))
    // The file as it was before the migration that marks them.
    const db = new DatabaseSync(fixture.usersDb)
    db.exec(
      'ALTER TABLE accounts DROP COLUMN before_sign_up; DELETE FROM schema_migrations WHERE version = 3; PRAGMA user_version = 2',
    )
    db.close()
    await fixture.ok(
      grantAccess({ person: 'iara', email: 'iara@example.org' }),
      {},
      { owner: 'bruno' },
    )

    const iara = await account(fixture, google('g-iara', 'iara@example.org'))

    const kept = (await fixture.ok(accountAccess(iara.account)))
      .filter((a) => a.role === 'keeper')
      .map((a) => a.person)
    expect(kept).toEqual(people.filter((p) => p !== 'iara').sort())
  })

  test('a Dono whose Pessoa is already an account is not linked again', async () => {
    const fixture = useFixture()
    await account(fixture, google('g-vera', 'vera@example.org'))
    await account(fixture, google('g-vera', 'vera@novo.org'))

    expect(
      await fixture.ok(signIn(google('g-other', 'vera@example.org', 'Vera'))),
    ).toEqual({ kind: 'claim' })
  })
})

describe('the account of a login', () => {
  test('is no one when her Pessoa stops being Dono, or for an unknown id', async () => {
    const fixture = useFixture()
    const vera = await account(fixture, google('g-vera', 'vera@example.org'))

    await fixture.ok(revokeAccess({ person: 'vera' }), {}, { owner: 'bruno' })

    expect(await fixture.ok(accountLogin(vera.account))).toBeNull()
    expect(await fixture.ok(accountLogin('nobody'))).toBeNull()
  })

  test('creates her Pessoa again when the file went missing', async () => {
    const fixture = useFixture()
    const nina = await account(fixture, google('g-1', 'n@example.org', 'Nina'))
    fixture.docs.remove('people/nina.md')

    const again = await account(fixture, google('g-1', 'n@example.org', 'Nina'))

    expect(again).toMatchObject({ account: nina.account, created: false })
    expect(fixture.docs.exists('people/nina.md')).toBe(true)
  })
})

test('a warm engine sees a rename and a revocation by another engine', async () => {
  const fixture = useFixture()
  const vera = await account(fixture, google('g-vera', 'vera@example.org'))
  const engine = makeEngine(fixture.vars)
  onTestFinished(() => engine.dispose())
  const login = () => engine.run(accountLogin(vera.account))
  expect(await login()).toMatchObject({ output: { name: 'Vera' } })
  expect(await login()).toMatchObject({ output: { name: 'Vera' } })
  await fixture.ok(personRename({ person: 'vera', name: 'Vera Luz' }))
  expect(await login()).toMatchObject({ output: { name: 'Vera Luz' } })
  await fixture.ok(revokeAccess({ person: 'vera' }), {}, { owner: 'bruno' })
  expect(await login()).toEqual({ exitCode: 0, output: null })
})

test('a warm account gains a new keeper role and loses it before slug reuse', async () => {
  const fixture = useFixture()
  const nina = await account(fixture, google('g-nina', 'n@example.org', 'Nina'))
  const as = { account: nina.account, owner: 'nina' }
  const engine = makeEngine(fixture.vars)
  onTestFinished(() => engine.dispose())
  const sees = async () => {
    const result = await engine.run(readVisiblePeople, as)
    if (result.exitCode !== 0) throw new Error(result.output.error.message)
    return result.output.map((person) => person.slug)
  }
  expect(await sees()).toEqual(['nina'])
  expect((await engine.run(personCreate({ name: 'Teste' }), as)).exitCode).toBe(
    0,
  )
  expect(await sees()).toEqual(['nina', 'teste'])
  expect(
    (await engine.run(personDelete({ person: 'teste' }), as)).exitCode,
  ).toBe(0)
  await fixture.ok(personCreate({ name: 'Teste' }))
  expect(await sees()).toEqual(['nina'])
})
