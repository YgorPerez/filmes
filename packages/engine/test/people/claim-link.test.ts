// The Link de reivindicação (#521, map #458): a keeper hands a Pessoa with
// no Conta over to her own Google account. One use, 7 days, revocable; the
// account that opens it becomes `self` of her, and the keepers stay.

import { describe, expect, test } from 'vite-plus/test'
import {
  accountAccess,
  claimByLink,
  claimLinkState,
  createClaimLink,
  readClaimLink,
  revokeClaimLinks,
  signIn,
  type RunOptions,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'

const google = (sub: string, email: string, name: string | null = null) => ({
  sub,
  email,
  name,
})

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
