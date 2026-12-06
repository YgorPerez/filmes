// The social visibility rule (#591, ADR 0012): `canSee(viewer, item)`, the
// one predicate every social read asks. Its author sees an item always;
// anyone else only when the author is public, the item is public and it is
// not Oculto.

import { describe, expect, test } from 'vite-plus/test'
import {
  canSee,
  isPublic,
  personCreate,
  setProfilePublic,
  signIn,
  type SocialItem,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'

const signUp = async (fixture: Fixture, sub: string, name: string) => {
  const result = await fixture.ok(
    signIn({ sub, email: `${sub}@example.org`, name }),
  )
  if (result.kind !== 'account') throw new Error('no account')
  return { account: result.account, owner: result.login.person }
}

const item = (over: Partial<SocialItem> = {}): SocialItem => ({
  owner: 'ana',
  visibility: 'public',
  hidden: false,
  ...over,
})

describe('canSee', () => {
  test('a public item of a public Pessoa is seen by anyone', async () => {
    const fixture = useFixture()
    await signUp(fixture, 'ana', 'Ana')

    expect(await fixture.ok(canSee(null, item()))).toBe(true)
    expect(await fixture.ok(canSee('beto', item()))).toBe(true)
  })

  test('a private or Oculto item is seen by its author alone', async () => {
    const fixture = useFixture()
    await signUp(fixture, 'ana', 'Ana')
    const own = [item({ visibility: 'private' }), item({ hidden: true })]

    for (const it of own) {
      expect(await fixture.ok(canSee('beto', it))).toBe(false)
      expect(await fixture.ok(canSee(null, it))).toBe(false)
      expect(await fixture.ok(canSee('ana', it))).toBe(true)
    }
  })

  test('nothing of a closed Perfil is seen by others, even what is public', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    await fixture.ok(
      setProfilePublic({ person: 'ana', public: false }),
      {},
      ana,
    )

    expect(await fixture.ok(isPublic('ana'))).toBe(false)
    expect(await fixture.ok(canSee('beto', item()))).toBe(false)
    expect(await fixture.ok(canSee('ana', item()))).toBe(true)
  })

  test('a Pessoa without her own Conta is never public', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    await fixture.ok(
      personCreate({ name: 'Lia', author: { name: 'Ana', email: 'a@x.org' } }),
      {},
      ana,
    )

    expect(await fixture.ok(isPublic('ana'))).toBe(true)
    for (const person of ['lia', 'bruno', 'ninguem'])
      expect(await fixture.ok(isPublic(person))).toBe(false)
    expect(await fixture.ok(canSee(null, item({ owner: 'lia' })))).toBe(false)
  })

  test('before any Conta exists, no one is public', async () => {
    const fixture = useFixture()

    expect(await fixture.ok(isPublic('bruno'))).toBe(false)
  })
})
