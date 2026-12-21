import { describe, expect, test } from 'vite-plus/test'
import {
  accountConsent,
  accountLogin,
  giveConsent,
  signIn,
  TERMS_VERSION,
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
      missing: ['adult', 'terms'],
      adultOn: null,
      terms: null,
    })

    await fixture.ok(
      giveConsent({ account: lia.account, adult: true, terms: TERMS_VERSION }),
    )

    expect(await fixture.ok(accountLogin(lia.account))).toMatchObject({
      person: 'lia',
    })
    expect(await fixture.ok(accountConsent(lia.account))).toMatchObject({
      missing: [],
      adultOn: '2026-11-20',
      terms: { version: TERMS_VERSION, on: '2026-11-20' },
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
    [{ adult: false, terms: TERMS_VERSION }, 'adult_required'],
    [{ adult: true, terms: 0 }, 'terms_required'],
    [{ adult: true, terms: TERMS_VERSION + 1 }, 'terms_required'],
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
      missing: ['adult', 'terms'],
    })
  })

  test('an unknown Conta has no step', async () => {
    const fixture = useFixture()

    expect(await fixture.ok(accountConsent('nobody'))).toBeNull()
    expect(
      await fixture.run(
        giveConsent({ account: 'nobody', adult: true, terms: TERMS_VERSION }),
      ),
    ).toMatchObject({
      exitCode: 2,
      output: { error: { code: 'invalid_usage' } },
    })
  })
})
