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
  readPerson,
  personKeepers,
  personView,
  removeKeeper,
  type RunOptions,
  claimByLink,
  claimLinkState,
  createClaimLink,
  readClaimLink,
  revokeClaimLinks,
  billboard,
  parseYaml,
  personReport,
  recommendSession,
  recordFeedback,
  resolvePerson,
  yamlToJson,
  ownerByEmail,
  personByEmail,
  personByLoginSlug,
  exportRatings,
  joinSession,
  listSessions,
  personSessions,
  readSession,
} from '../../src/index.ts'
import { useFixture, type Fixture, doc } from '../fixture.ts'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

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

const AS_BRUNO = { owner: 'bruno' }

const codeOf = async (outcome: ReturnType<Fixture['run']>) => {
  const done = await outcome
  return done.exitCode === 0 ? 'ok' : done.output.error.code
}

// Accounts

// Open sign-up (#497, map #458): a verified Google login is an account in
// users.sqlite, known by Google's `sub`, and Dono of her own Pessoa. The
// fixture's Donos (Bruno, Vera) keep what they had: their first login links
// the account to their Pessoa and keeps every Pessoa of the moment.

/** Signs in and expects an account. */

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

// Access

// A Pessoa's access (#166): an admin gives an existing Pessoa the Google
// e-mail that makes her a Dono, and takes it away; her taste stays.

const file = (slug: string) => doc('people', `${slug}.md`)

describe('giving access', () => {
  test('makes the Pessoa a Dono, not admin, with the e-mail in lower case', async () => {
    const fixture = useFixture()
    const before = await fixture.ok(readPerson(file('quim')))

    const result = await fixture.ok(
      grantAccess({ person: 'quim', email: ' Quim@Example.org ' }),
      {},
      AS_BRUNO,
    )

    expect(result).toEqual({ person: 'quim', new: true })
    const quim = await fixture.ok(readPerson(file('quim')))
    expect(quim).toEqual({
      ...before,
      owner: true,
      email: 'quim@example.org',
      admin: false,
    })
  })

  test('keeps her own address, which is no clash', async () => {
    const fixture = useFixture()
    // Iara has an e-mail in the fixture but is not a Dono.
    await fixture.ok(
      grantAccess({ person: 'iara', email: 'IARA@example.org' }),
      {},
      AS_BRUNO,
    )
    expect(fixture.docs.read(file('iara'))).toMatch(
      /owner: true\nemail: iara@example\.org\n/,
    )
  })

  test.each([
    ['', 'email_required'],
    ['quim@x', 'invalid_email'],
    ['Vera@example.org', 'email_taken'],
  ])('refuses %j: %s', async (email, reason) => {
    const fixture = useFixture()
    const outcome = await fixture.run(
      grantAccess({ person: 'quim', email }),
      {},
      AS_BRUNO,
    )
    expect(outcome).toMatchObject({
      exitCode: 2,
      output: { error: { code: 'invalid_usage', reason } },
    })
    const quim = await fixture.ok(readPerson(file('quim')))
    expect(quim.owner).toBe(false)
    expect(quim.email).toBeNull()
  })
})

describe('giving access', () => {
  test('refuses a Pessoa who is a Dono already', async () => {
    const fixture = useFixture()
    const outcome = await fixture.run(
      grantAccess({ person: 'vera', email: 'outra@example.org' }),
      {},
      AS_BRUNO,
    )
    expect(outcome).toMatchObject({
      exitCode: 2,
      output: { error: { reason: 'already_owner' } },
    })
    expect(fixture.docs.read(file('vera'))).toContain('email: vera@example.org')
  })
})

describe('taking access away', () => {
  test('removes the e-mail and the Dono mark and keeps her taste', async () => {
    const fixture = useFixture()
    const before = await fixture.ok(readPerson(file('vera')))

    const result = await fixture.ok(
      revokeAccess({ person: 'vera' }),
      {},
      AS_BRUNO,
    )

    expect(result).toEqual({ person: 'vera', new: true })
    const vera = await fixture.ok(readPerson(file('vera')))
    expect(vera).toEqual({
      ...before,
      owner: false,
      email: null,
      admin: false,
    })
    const text = fixture.docs.read(file('vera'))
    expect(text).not.toMatch(/owner:|email:/)
    // She is still a Pessoa, by name.
    expect((await fixture.ok(readPeople)).map((p) => p.slug)).toContain('vera')
  })

  test('changes nothing on a Pessoa without access', async () => {
    const fixture = useFixture()
    const before = fixture.docs.read(file('quim'))
    const result = await fixture.ok(
      revokeAccess({ person: 'quim' }),
      {},
      AS_BRUNO,
    )
    expect(result).toEqual({ person: 'quim', new: false })
    expect(fixture.docs.read(file('quim'))).toBe(before)
  })

  test('never takes the logged-in Dono her own', async () => {
    const fixture = useFixture()
    const outcome = await fixture.run(
      revokeAccess({ person: 'bruno' }),
      {},
      AS_BRUNO,
    )
    expect(outcome).toMatchObject({
      exitCode: 2,
      output: { error: { code: 'invalid_usage', reason: 'own_access' } },
    })
    expect(fixture.docs.read(file('bruno'))).toContain(
      'email: bruno@example.org',
    )
  })
})

// Claim

// Claiming by e-mail (#518, map #458): a Pessoa no Conta is yet, with the
// e-mail a new Google login verified, becomes that Conta's own Pessoa
// (`self`), Dono of herself, with her taste; who kept her stays a keeper
// until she takes one away.

const as = (signed: { account: string; login: { person: string } }) =>
  ({ account: signed.account, owner: signed.login.person }) as RunOptions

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

describe('keepers after a claim', () => {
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
})

describe('keeper access', () => {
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

// Claim link

// The Link de reivindicação (#521, map #458): a keeper hands a Pessoa with
// no Conta over to her own Google account. One use, 7 days, revocable; the
// account that opens it becomes `self` of her, and the keepers stay.

/** Vera's Conta, keeper of every Pessoa of the fixture. */
const asVera = async (fixture: Fixture): Promise<RunOptions> => {
  const vera = await fixture.ok(signIn(google('g-vera', 'vera@example.org')))
  if (vera.kind !== 'account') throw new Error('no account')
  return { account: vera.account, owner: 'vera' }
}

/** A Link de reivindicação for Teo, made by Vera. */
const teoLink = async (fixture: Fixture) => {
  const as = await asVera(fixture)
  const made = await fixture.ok(createClaimLink({ person: 'teo' }), {}, as)
  return { as, token: made.token }
}

describe('Link de reivindicação', () => {
  test('a new Google account opens it and becomes Teo, the keepers stay', async () => {
    const fixture = useFixture()
    const { as, token } = await teoLink(fixture)

    expect(await fixture.ok(readClaimLink(token))).toEqual({
      status: 'valid',
      person: 'teo',
      name: 'Teo',
    })
    const claimed = await fixture.ok(
      claimByLink({ token, identity: google('g-teo', 'Teo@Example.org') }),
    )

    expect(claimed).toMatchObject({
      kind: 'account',
      login: { person: 'teo', email: 'teo@example.org' },
    })
    if (claimed.kind !== 'account') return
    expect(await fixture.ok(accountAccess(claimed.account))).toEqual([
      { person: 'teo', role: 'self' },
    ])
    expect(fixture.docs.read('people/teo.md')).toMatch(
      /owner: true\nemail: teo@example.org/,
    )
    expect(await fixture.ok(accountAccess(as.account ?? ''))).toContainEqual({
      person: 'teo',
      role: 'keeper',
    })
    // Signing in again is the same account, on Teo.
    expect(
      await fixture.ok(signIn(google('g-teo', 'teo@example.org'))),
    ).toMatchObject({ account: claimed.account, login: { person: 'teo' } })
  })

  test('used once, it refuses the next', async () => {
    const fixture = useFixture()
    const { token } = await teoLink(fixture)
    await fixture.ok(
      claimByLink({ token, identity: google('g-teo', 'teo@example.org') }),
    )

    expect(await fixture.ok(readClaimLink(token))).toEqual({ status: 'used' })
    expect(
      await fixture.ok(
        claimByLink({ token, identity: google('g-x', 'x@example.org') }),
      ),
    ).toEqual({ kind: 'refused', reason: 'used' })
    expect(fixture.docs.exists('people/x.md')).toBe(false)
  })

  test('it works for 7 days, counting the day it was made', async () => {
    const fixture = useFixture()
    const { token } = await teoLink(fixture)
    const on = (day: string) => ({ FILMES_HOJE: day })

    expect(await fixture.ok(readClaimLink(token), on('2026-11-26'))).toEqual({
      status: 'valid',
      person: 'teo',
      name: 'Teo',
    })
    expect(await fixture.ok(readClaimLink(token), on('2026-11-27'))).toEqual({
      status: 'expired',
    })
    expect(
      await fixture.ok(
        claimByLink({ token, identity: google('g-teo', 'teo@example.org') }),
        on('2026-11-27'),
      ),
    ).toEqual({ kind: 'refused', reason: 'expired' })
  })

  test('a revoked link, or one a newer link replaced, refuses', async () => {
    const fixture = useFixture()
    const { as, token } = await teoLink(fixture)
    const newer = await fixture.ok(createClaimLink({ person: 'teo' }), {}, as)

    expect(await fixture.ok(readClaimLink(token))).toEqual({
      status: 'revoked',
    })
    expect(await fixture.ok(claimLinkState('teo'), {}, as)).toEqual({
      claimable: true,
      live: { expiresOn: '2026-11-27' },
    })
    expect(
      await fixture.ok(revokeClaimLinks({ person: 'teo' }), {}, as),
    ).toEqual({ person: 'teo', revoked: 1 })
    expect(
      await fixture.ok(
        claimByLink({
          token: newer.token,
          identity: google('g-teo', 'teo@example.org'),
        }),
      ),
    ).toEqual({ kind: 'refused', reason: 'revoked' })
    expect(await fixture.ok(claimLinkState('teo'), {}, as)).toEqual({
      claimable: true,
      live: null,
    })
    expect(await fixture.ok(readClaimLink('nonsense'))).toEqual({
      status: 'unknown',
    })
  })

  test('an account whose own Pessoa has Notas cannot claim a second', async () => {
    const fixture = useFixture()
    const { token } = await teoLink(fixture)
    const bruno = await fixture.ok(
      signIn(google('g-bruno', 'bruno@example.org')),
    )
    if (bruno.kind !== 'account') throw new Error('no account')
    const before = fixture.docs.read('people/teo.md')

    expect(
      await fixture.ok(
        claimByLink({
          token,
          identity: google('g-bruno', 'bruno@example.org'),
        }),
      ),
    ).toEqual({ kind: 'refused', reason: 'has_ratings' })
    expect(fixture.docs.read('people/teo.md')).toBe(before)
    expect(await fixture.ok(readClaimLink(token))).toMatchObject({
      status: 'valid',
    })
    expect(await fixture.ok(accountAccess(bruno.account))).toContainEqual({
      person: 'bruno',
      role: 'self',
    })
  })

  test('an account with an empty Pessoa of its own moves to her and drops it', async () => {
    const fixture = useFixture()
    const { token } = await teoLink(fixture)
    const nina = await fixture.ok(
      signIn(google('g-nina', 'nina@example.org', 'Nina')),
    )
    if (nina.kind !== 'account') throw new Error('no account')

    const claimed = await fixture.ok(
      claimByLink({ token, identity: google('g-nina', 'nina@example.org') }),
    )

    expect(claimed).toMatchObject({
      kind: 'account',
      account: nina.account,
      login: { person: 'teo', email: 'nina@example.org' },
    })
    expect(fixture.docs.exists('people/nina.md')).toBe(false)
    expect(await fixture.ok(accountAccess(nina.account))).toEqual([
      { person: 'teo', role: 'self' },
    ])
  })

  test('a new account whose e-mail another Pessoa has is refused', async () => {
    const fixture = useFixture()
    const { token } = await teoLink(fixture)

    expect(
      await fixture.ok(
        claimByLink({ token, identity: google('g-i', 'iara@example.org') }),
      ),
    ).toEqual({ kind: 'refused', reason: 'email_taken' })
  })

  test('a Dono, or the keeper herself, gets no link', async () => {
    const fixture = useFixture()
    const as = await asVera(fixture)

    for (const person of ['vera', 'bruno'])
      expect(
        (await fixture.run(createClaimLink({ person }), {}, as)).exitCode,
      ).toBe(2)
    expect(await fixture.ok(claimLinkState('bruno'), {}, as)).toEqual({
      claimable: false,
      live: null,
    })
  })
})

// Owners

// Several Donos (#131). The fixture has two: Bruno and Vera, each with her
// own email. The logged-in one (`engine.run(op, { owner })`) is "dono",
// "Você" on the Cartaz, the Dono who opens a Session and speaks for herself
// in its Feedback, and signs the commit. With no login (a script, the
// tests), the first Dono by slug, Bruno.

const VERA = { owner: 'vera' }

const front = (fixture: Fixture, id: string) => {
  const text = fixture.docs.read(doc('sessions', `${id}.md`))
  return yamlToJson(parseYaml(text.slice(4, text.indexOf('\n---', 4)))) as {
    owner: string
    feedback: { reactions: { person: string; relayed?: boolean }[] }
  }
}

describe('two Donos', () => {
  test('the reload reads both', async () => {
    const fixture = useFixture()

    const people = await fixture.ok(readPeople)

    expect(people.filter((p) => p.owner).map((p) => p.slug)).toEqual([
      'bruno',
      'vera',
    ])
  })

  test('"dono" is the logged-in Dono, else the first by slug', async () => {
    const fixture = useFixture()

    expect((await fixture.ok(resolvePerson('dono'))).slug).toBe('bruno')
    expect((await fixture.ok(resolvePerson('Dono'), {}, VERA)).slug).toBe(
      'vera',
    )
  })
})

describe('two Donos', () => {
  test('each opens her own Session and is "Você" on its Cartaz', async () => {
    const fixture = useFixture()

    const vera = await fixture.ok(
      recommendSession({ attendees: ['dono', 'bruno'] }),
      {},
      VERA,
    )
    const bruno = await fixture.ok(
      recommendSession({ attendees: ['dono', 'iara'] }),
    )

    expect(vera.attendees).toEqual(['vera', 'bruno'])
    expect(vera.session.id).toBe('2026-11-20-bruno')
    expect(front(fixture, vera.session.id).owner).toBe('vera')
    expect(front(fixture, bruno.session.id).owner).toBe('bruno')
    const labels = async (owner?: string) =>
      (
        await fixture.ok(
          billboard({ session: vera.session.id }),
          {},
          owner === undefined ? {} : { owner },
        )
      ).billboard.attendees.map((p) => [p.slug, p.label, p.owner])
    expect(await labels('vera')).toEqual([
      ['vera', 'Você', true],
      ['bruno', 'Bruno', false],
    ])
    expect(await labels('bruno')).toEqual([
      ['vera', 'Vera', false],
      ['bruno', 'Você', true],
    ])
    // No login: the Session's own Dono.
    expect(await labels()).toEqual(await labels('vera'))
  })
})

describe('two Donos', () => {
  test('who records the Feedback speaks for herself', async () => {
    const fixture = useFixture()
    const { session, films } = await fixture.ok(
      recommendSession({ attendees: ['dono', 'vera'] }),
    )
    expect(front(fixture, session.id).owner).toBe('bruno')

    const result = await fixture.ok(
      recordFeedback({
        session: session.id,
        film: films[0]!.id,
        ratings: ['dono=4,5', 'bruno=4'],
        comments: ['vera=lindo'],
      }),
      {},
      VERA,
    )

    expect(front(fixture, session.id).owner).toBe('vera')
    expect(front(fixture, session.id).feedback.reactions).toEqual([
      expect.objectContaining({ person: 'bruno', relayed: true }),
      expect.not.objectContaining({ relayed: true }),
    ])
    expect(result.withoutReaction).toEqual([])
  })

  test('a Relato about another Dono, never about the logged-in one', async () => {
    const fixture = useFixture()
    const report = (person: string) =>
      fixture.run(personReport({ person, text: 'curte drama' }), {}, VERA)

    expect((await report('bruno')).exitCode).toBe(0)
    expect(await report('dono')).toEqual({
      exitCode: 2,
      output: {
        error: {
          code: 'invalid_usage',
          message: 'o Dono falando do próprio gosto é Declarado, não Relato',
        },
      },
    })
  })
})

describe('two Donos', () => {
  test('the logged-in Dono signs the commit', async () => {
    const fixture = useFixture()
    const changes = fixture.trackChanges()

    await fixture.ok(recommendSession({ attendees: ['dono'] }), {}, VERA)

    expect(changes()[0]?.author).toBe('Vera <vera@example.org>')
  })
})

// Logins

// Who may log in (#464): the app asks the engine which Pessoa has an
// e-mail, and whether she is Dono, instead of reading filmes-dados itself.
// The fixture has two Donos (Bruno, Vera) and Iara, with an e-mail and no
// access.

const writePeople = (fixture: Fixture, files: Record<string, string>) => {
  for (const [name, text] of Object.entries(files))
    writeFileSync(join(fixture.data, 'people', name), text)
}

describe('the login directory', () => {
  test('finds a Dono by her e-mail, in any case and with spaces', async () => {
    const fixture = useFixture()

    expect(await fixture.ok(ownerByEmail(' Vera@Example.ORG '))).toEqual({
      person: 'vera',
      name: 'Vera',
      email: 'vera@example.org',
      admin: false,
    })
  })

  test('finds a Pessoa who is not Dono, but never as Dono', async () => {
    const fixture = useFixture()

    expect(await fixture.ok(personByEmail('iara@example.org'))).toEqual({
      person: 'iara',
      name: 'Iara',
      email: 'iara@example.org',
      admin: false,
    })
    expect(await fixture.ok(ownerByEmail('iara@example.org'))).toBeNull()
    expect(await fixture.ok(personByEmail('ninguem@example.org'))).toBeNull()
  })

  test('lets a Pessoa created through the app log in at once', async () => {
    const fixture = useFixture()

    await fixture.ok(
      personCreate({
        name: 'Zeca',
        owner: true,
        email: 'Zeca@Example.org',
      }),
      {},
      AS_BRUNO,
    )

    expect(await fixture.ok(ownerByEmail('zeca@example.org'))).toMatchObject({
      person: 'zeca',
      name: 'Zeca',
    })
  })

  test('follows access given and taken away', async () => {
    const fixture = useFixture()

    await fixture.ok(
      grantAccess({ person: 'iara', email: 'iara@example.org' }),
      {},
      AS_BRUNO,
    )
    expect((await fixture.ok(ownerByEmail('iara@example.org')))?.person).toBe(
      'iara',
    )
    await fixture.ok(revokeAccess({ person: 'vera' }), {}, AS_BRUNO)
    expect(await fixture.ok(ownerByEmail('vera@example.org'))).toBeNull()
  })

  test('lets no one in by an e-mail two Pessoas share', async () => {
    const fixture = useFixture()
    writePeople(fixture, {
      'a.md': '---\nname: A\nemail: same@example.org\n---\n',
      'b.md': '---\nname: B\nemail: same@example.org\n---\n',
    })

    expect(await fixture.ok(personByEmail('same@example.org'))).toBeNull()
    expect(await fixture.ok(personByLoginSlug('a'))).toBeNull()
  })

  test('skips the files the engine refuses, and lets the others in', async () => {
    const fixture = useFixture()
    writePeople(fixture, {
      // No name: the engine refuses the file, so no one gets in by it.
      'ana.md': '---\nowner: true\nemail: ana@example.org\n---\n',
      // A frontmatter that never closes.
      'tito.md': '---\nname: Tito\nowner: true\nemail: tito@example.org\n',
      'notes.txt':
        '---\nname: Notes\nowner: true\nemail: notes@example.org\n---\n',
      'bia.md': '---\nname: Bia\nowner: true\nemail: bia\n---\n',
    })

    expect(await fixture.ok(ownerByEmail('ana@example.org'))).toBeNull()
    expect(await fixture.ok(ownerByEmail('tito@example.org'))).toBeNull()
    expect(await fixture.ok(ownerByEmail('notes@example.org'))).toBeNull()
    expect(await fixture.ok(ownerByEmail('bia'))).toBeNull()
    expect((await fixture.ok(ownerByEmail('bruno@example.org')))?.person).toBe(
      'bruno',
    )
  })

  test('finds a Pessoa by her slug only while her e-mail is hers alone', async () => {
    const fixture = useFixture()

    expect(await fixture.ok(personByLoginSlug('iara'))).toMatchObject({
      person: 'iara',
      email: 'iara@example.org',
    })
    expect(await fixture.ok(personByLoginSlug('lopo'))).toBeNull()
    expect(await fixture.ok(personByLoginSlug('ninguem'))).toBeNull()
    expect(await fixture.ok(personByLoginSlug('../people/iara'))).toBeNull()
    expect(await fixture.ok(personByLoginSlug(''))).toBeNull()
  })
})

// Isolation

// Account isolation (#516, map #458): a Conta sees only the Pessoas it has
// Acesso to (`self`, `keeper`) and the Sessions of their Donos or with her
// among the Presentes; anything else is not there for it. The edge names the
// Conta (`account`) or the logged-in Pessoa (`owner`, as the MCP does); the
// Session link names neither and sees its Session.

const AUTHOR = { name: 'Teste', email: 'teste@example.org' }

/** A new Conta and her own Pessoa. */
const signUp = async (fixture: Fixture, sub: string, name: string) => {
  const result = await fixture.ok(
    signIn({ sub, email: `${sub}@example.org`, name }),
  )
  if (result.kind !== 'account') throw new Error('no account')
  return { account: result.account, person: result.login.person }
}

/** Ana's Conta, a Pessoa she created and a Session of the two. */
const anaWithSession = async (fixture: Fixture) => {
  const ana = await signUp(fixture, 'ana', 'Ana')
  const as: RunOptions = { account: ana.account, owner: ana.person }
  await fixture.ok(personCreate({ name: 'Caio', author: AUTHOR }), {}, as)
  const opened = await fixture.ok(
    recommendSession({ attendees: ['ana', 'caio'], count: 3 }),
    {},
    as,
  )
  return { ana, as, session: opened.session.id }
}

/** `ok`, or the error's code. */

describe('account isolation', () => {
  test('another Conta lists nothing of hers and finds none of it', async () => {
    const fixture = useFixture()
    const { session } = await anaWithSession(fixture)
    const beto = await signUp(fixture, 'beto', 'Beto')
    const as: RunOptions = { account: beto.account, owner: beto.person }
    const run: Fixture['run'] = (effect) => fixture.run(effect, {}, as)

    expect(
      (await fixture.ok(readVisiblePeople, {}, as)).map((p) => p.slug),
    ).toEqual(['beto'])
    expect((await fixture.ok(listSessions, {}, as)).sessions).toEqual([])
    for (const person of ['ana', 'caio', 'Caio', 'bruno'])
      expect(await codeOf(run(personView(person)))).toBe('unknown_person')
    expect(await codeOf(run(readSession(session)))).toBe('unknown_session')
    expect(await codeOf(run(exportRatings('caio', 'imdb')))).toBe(
      'unknown_person',
    )
    // Nor can she bring them to a Session of her own.
    expect(
      await codeOf(
        run(recommendSession({ attendees: ['beto', 'caio'], count: 3 })),
      ),
    ).toBe('unknown_person')
  })

  test('her own Conta sees the Pessoa she created and their Session', async () => {
    const fixture = useFixture()
    const { as, session } = await anaWithSession(fixture)

    expect(
      (await fixture.ok(readVisiblePeople, {}, as)).map((p) => p.slug),
    ).toEqual(['ana', 'caio'])
    expect(
      (await fixture.ok(listSessions, {}, as)).sessions.map((s) => s.id),
    ).toEqual([session])
    expect(
      (await fixture.ok(personSessions('caio'), {}, as)).recent.map(
        (s) => s.id,
      ),
    ).toEqual([session])
    expect(
      await codeOf(fixture.run(exportRatings('caio', 'imdb'), {}, as)),
    ).toBe('ok')
  })

  test('the logged-in Pessoa stands for her Conta, as the MCP passes her', async () => {
    const fixture = useFixture()
    const { session } = await anaWithSession(fixture)
    const beto = await signUp(fixture, 'beto', 'Beto')

    const read = await fixture.run(
      readSession(session),
      {},
      {
        owner: beto.person,
      },
    )

    expect(read.exitCode).toBe(1)
    expect(
      await codeOf(fixture.run(personView('ana'), {}, { owner: 'ana' })),
    ).toBe('ok')
  })

  test('a Presente sees the Session with her, not the Dono’s other Pessoas', async () => {
    const fixture = useFixture()
    const { ana, as, session } = await anaWithSession(fixture)
    // Ana's Session link: Beto joins as a guest, then signs up as himself
    // (the claim is #518); here he is Presente by his own new Pessoa.
    const beto = await signUp(fixture, 'beto', 'Beto')
    const withBeto = await fixture.ok(
      recommendSession({ attendees: ['ana', 'beto'], count: 3 }),
      {},
      // A Dono of before sign-up, with no Conta, names anyone.
      { owner: ana.person, account: null },
    )
    const his: RunOptions = { account: beto.account }

    const listed = (await fixture.ok(listSessions, {}, his)).sessions
    expect(listed.map((s) => s.id)).toEqual([withBeto.session.id])
    expect(
      await codeOf(fixture.run(readSession(withBeto.session.id), {}, his)),
    ).toBe('ok')
    expect(await codeOf(fixture.run(readSession(session), {}, his))).toBe(
      'unknown_session',
    )
    expect(await codeOf(fixture.run(personView('caio'), {}, his))).toBe(
      'unknown_person',
    )
    expect(await codeOf(fixture.run(personView('caio'), {}, as))).toBe('ok')
  })

  test('a guest of the Session link is kept by the Session Dono’s Conta', async () => {
    const fixture = useFixture()
    const { ana, as, session } = await anaWithSession(fixture)

    // No one is logged in on the link.
    const joined = await fixture.ok(joinSession({ session, name: 'Marina' }))

    expect(await fixture.ok(accountAccess(ana.account))).toContainEqual({
      person: joined.person,
      role: 'keeper',
    })
    expect(await codeOf(fixture.run(personView('marina'), {}, as))).toBe('ok')
  })

  test('a Dono an admin grants keeps only the Pessoas of before sign-up', async () => {
    const fixture = useFixture()
    const before = (await fixture.ok(readPeople)).map((p) => p.slug)
    const { session } = await anaWithSession(fixture)
    // Vera, a Dono of before sign-up, logs in after Ana signed up.
    const vera = await signUp(fixture, 'vera', 'Vera')
    await fixture.ok(
      grantAccess({ person: 'iara', email: 'iara@example.org' }),
      {},
      { owner: 'bruno', account: null },
    )

    const iara = await signUp(fixture, 'iara', 'Iara')
    const hers: RunOptions = { account: iara.account }

    expect(iara.person).toBe('iara')
    expect(
      (await fixture.ok(readVisiblePeople, {}, hers)).map((p) => p.slug),
    ).toEqual(before)
    expect(
      (await fixture.ok(readVisiblePeople, {}, { account: vera.account })).map(
        (p) => p.slug,
      ),
    ).toEqual(before)
    for (const person of ['ana', 'caio'])
      expect(await codeOf(fixture.run(personView(person), {}, hers))).toBe(
        'unknown_person',
      )
    expect(await codeOf(fixture.run(readSession(session), {}, hers))).toBe(
      'unknown_session',
    )
  })

  test('a Conta the edge names but users.sqlite lacks sees nothing', async () => {
    const fixture = useFixture()
    await signUp(fixture, 'ana', 'Ana')

    const people = await fixture.ok(readVisiblePeople, {}, { account: 'gone' })

    expect(people).toEqual([])
  })
})
