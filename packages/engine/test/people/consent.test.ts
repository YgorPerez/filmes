import { DatabaseSync } from 'node:sqlite'
import { describe, expect, test } from 'vite-plus/test'
import {
  accountConsent,
  accountLogin,
  giveConsent,
  publicProfile,
  signIn,
  TERMS,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'

// The sign-up step (#2534): a Conta declares she is 18 or older and accepts
// the Termos de Uso and the Política de Privacidade before the app is hers.

const signedUp = async (fixture: Fixture, email: string) => {
  const result = await fixture.ok(
    signIn({ sub: `g-${email}`, email, name: null }),
  )
  if (result.kind !== 'account') throw new Error(`no account: ${result.kind}`)
  return result
}

describe('the sign-up step', () => {
  test('a new Conta is no one until she declares her age and accepts the Termos', async () => {
    const fixture = useFixture()
    const lia = await signedUp(fixture, 'lia@example.org')

    expect(lia.consentPending).toBe(true)
    expect(await fixture.ok(accountLogin(lia.account))).toBeNull()
    expect(await fixture.ok(accountConsent(lia.account))).toEqual({
      person: 'lia',
      name: 'Lia',
      missing: ['adult', 'terms', 'visibility'],
      adultOn: null,
      terms: null,
      visibilityOn: null,
    })

    await fixture.ok(
      giveConsent({
        account: lia.account,
        adult: true,
        terms: TERMS.version,
        visibility: 'public',
      }),
    )

    expect(await fixture.ok(accountLogin(lia.account))).toMatchObject({
      person: 'lia',
    })
    expect(await fixture.ok(accountConsent(lia.account))).toMatchObject({
      missing: [],
      adultOn: '2026-11-20',
      terms: { version: TERMS.version, on: '2026-11-20' },
      visibilityOn: '2026-11-20',
    })
    const again = await signedUp(fixture, 'lia@example.org')
    expect(again.consentPending).toBe(false)
  })

  test('a Dono of before the step confirms it too', async () => {
    const fixture = useFixture()
    const vera = await signedUp(fixture, 'vera@example.org')

    expect(vera.consentPending).toBe(true)
    expect(await fixture.ok(accountLogin(vera.account))).toBeNull()
  })

  test('her rights need no step: she is found for them, and still no one for the app', async () => {
    const fixture = useFixture()
    const lia = await signedUp(fixture, 'lia@example.org')

    expect(
      await fixture.ok(accountLogin(lia.account, { beforeConsent: true })),
    ).toMatchObject({ person: 'lia', email: 'lia@example.org' })
    // Finding her for her rights does not let the app in afterwards.
    expect(await fixture.ok(accountLogin(lia.account))).toBeNull()
  })

  test.each([
    [
      { adult: false, terms: TERMS.version, visibility: 'public' as const },
      'adult_required',
    ],
    [
      { adult: true, terms: 0, visibility: 'public' as const },
      'terms_required',
    ],
    [
      { adult: true, terms: TERMS.version + 1, visibility: 'private' as const },
      'terms_required',
    ],
    [
      { adult: true, terms: TERMS.version, visibility: null },
      'visibility_required',
    ],
  ])('refuses %j: %s, and records nothing', async (answers, reason) => {
    const fixture = useFixture()
    const lia = await signedUp(fixture, 'lia@example.org')

    const outcome = await fixture.run(
      giveConsent({ account: lia.account, ...answers }),
    )

    expect(outcome).toMatchObject({
      exitCode: 2,
      output: { error: { code: 'invalid_usage', reason } },
    })
    expect(await fixture.ok(accountConsent(lia.account))).toMatchObject({
      missing: ['adult', 'terms', 'visibility'],
    })
  })

  test('an unknown Conta has no step', async () => {
    const fixture = useFixture()

    expect(await fixture.ok(accountConsent('nobody'))).toBeNull()
    expect(
      await fixture.run(
        giveConsent({
          account: 'nobody',
          adult: true,
          terms: TERMS.version,
          visibility: 'public',
        }),
      ),
    ).toMatchObject({
      exitCode: 2,
      output: { error: { code: 'invalid_usage' } },
    })
  })
})

// The Visibilidade of the Perfil (#2535): no default. She picks a public or a
// private Perfil, and the one choice sets the Perfil and her Histórico.
const beforeTheChoice = (fixture: Fixture, account: string) => {
  const db = new DatabaseSync(fixture.usersDb)
  try {
    db.prepare('UPDATE accounts SET visibility_on = NULL WHERE id = ?').run(
      account,
    )
  } finally {
    db.close()
  }
}

describe('the visibility choice of the sign-up step', () => {
  const profileOf = (fixture: Fixture, person: string) =>
    fixture.ok(publicProfile({ handle: person, viewer: person }))

  test.each([
    ['public' as const, { public: true, showHistory: true }],
    ['private' as const, { public: false, showHistory: false }],
  ])(
    'a %s Perfil sets the Perfil and the Histórico together',
    async (choice, profile) => {
      const fixture = useFixture()
      const lia = await signedUp(fixture, 'lia@example.org')

      await fixture.ok(
        giveConsent({
          account: lia.account,
          adult: true,
          terms: TERMS.version,
          visibility: choice,
        }),
      )

      expect(await profileOf(fixture, 'lia')).toMatchObject(profile)
      // A private Perfil is no one else's to see.
      const seen = await fixture.run(
        publicProfile({ handle: 'lia', viewer: null }),
      )
      expect(seen.exitCode === 0).toBe(choice === 'public')
    },
  )

  test('a Conta that accepted the Termos before the choice is asked only the choice', async () => {
    const fixture = useFixture()
    const lia = await signedUp(fixture, 'lia@example.org')
    await fixture.ok(
      giveConsent({
        account: lia.account,
        adult: true,
        terms: TERMS.version,
        visibility: 'public',
      }),
    )
    // As a Conta of before #2535: her age and the Termos, and no choice.
    beforeTheChoice(fixture, lia.account)
    expect(await fixture.ok(accountLogin(lia.account))).toBeNull()
    expect(await fixture.ok(accountConsent(lia.account))).toMatchObject({
      missing: ['visibility'],
      visibilityOn: null,
    })

    // Her age and the Termos stay given: only the choice is required.
    await fixture.ok(
      giveConsent({
        account: lia.account,
        adult: false,
        terms: 0,
        visibility: 'private',
      }),
    )

    expect(await fixture.ok(accountLogin(lia.account))).toMatchObject({
      person: 'lia',
    })
    expect(await fixture.ok(accountConsent(lia.account))).toMatchObject({
      missing: [],
      adultOn: '2026-11-20',
      terms: { version: TERMS.version, on: '2026-11-20' },
      visibilityOn: '2026-11-20',
    })
    expect(await profileOf(fixture, 'lia')).toMatchObject({
      public: false,
      showHistory: false,
    })
  })
})
