import { describe, expect, test } from 'vite-plus/test'
import {
  acceptFriendInvite,
  block,
  cancelFriendInvite,
  createFriendInvite,
  deleteMyAccount,
  exportMyData,
  following,
  friendInvite,
  profileHide,
  readFriendInvite,
  setProfilePublic,
  unblock,
  unfollow,
} from '../../src/index.ts'
import { asAdmin, signUp } from '../data/accounts.ts'
import { onSqlite, useFixture, type Fixture } from '../fixture.ts'
import { unzipStored } from '../imports/zip.ts'

type Conta = Awaited<ReturnType<typeof signUp>>

const on = (day: string) => ({ FILMES_HOJE: day })

/** Ana and Beto, each with a Conta and an open Perfil, and Ana's Convite de amizade. */
const invited = async (fixture: Fixture) => {
  const ana = await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')
  const { token } = await fixture.ok(createFriendInvite({}), {}, ana.as)
  return { fixture, ana, beto, link: { handle: 'ana', token } }
}

/** The error an operation is refused with. */
const fail = async (fixture: Fixture, ...run: Parameters<Fixture['run']>) => {
  const outcome = await fixture.run(...run)
  if (outcome.exitCode === 0) throw new Error('expected a refusal')
  return outcome.output.error
}

/** Whom she follows, by slug. */
const follows = async (fixture: Fixture, { person }: Conta) =>
  (await fixture.ok(following({ handle: person, viewer: person }))).people.map(
    (p) => p.handle,
  )

const close = (fixture: Fixture, { person, as }: Conta) =>
  fixture.ok(setProfilePublic({ person, public: false }), {}, as)

describe('a Convite de amizade', () => {
  test('opened changes nothing, and accepted makes both follow each other', async () => {
    const { fixture, ana, beto, link } = await invited(useFixture())

    expect(
      await fixture.ok(readFriendInvite({ ...link, viewer: null })),
    ).toEqual({ handle: 'ana', name: 'Ana' })
    expect(
      await fixture.ok(readFriendInvite({ ...link, viewer: 'beto' })),
    ).toEqual({ handle: 'ana', name: 'Ana' })
    expect(await follows(fixture, ana)).toEqual([])
    expect(await follows(fixture, beto)).toEqual([])

    expect(await fixture.ok(acceptFriendInvite(link), {}, beto.as)).toEqual({
      handle: 'ana',
      name: 'Ana',
      new: true,
    })
    expect(await follows(fixture, ana)).toEqual(['beto'])
    expect(await follows(fixture, beto)).toEqual(['ana'])
  })

  test('works for any number of people, and stays the same link', async () => {
    const { fixture, ana, beto, link } = await invited(useFixture())
    const caio = await signUp(fixture, 'caio', 'Caio')
    await fixture.ok(acceptFriendInvite(link), {}, beto.as)
    await fixture.ok(acceptFriendInvite(link), {}, caio.as)

    expect((await follows(fixture, ana)).toSorted()).toEqual(['beto', 'caio'])
    const again = await fixture.ok(createFriendInvite({}), {}, ana.as)
    expect(again.token).toBe(link.token)
    expect(await fixture.ok(friendInvite, {}, ana.as)).toEqual({
      profile: 'open',
      live: { token: link.token, expiresOn: '2026-11-27' },
    })
  })

  test('accepted twice changes nothing, even after one of them stopped following', async () => {
    const { fixture, ana, beto, link } = await invited(useFixture())
    await fixture.ok(acceptFriendInvite(link), {}, beto.as)
    await fixture.ok(unfollow({ handle: 'beto' }), {}, ana.as)

    expect(
      await fixture.ok(acceptFriendInvite(link), {}, beto.as),
    ).toMatchObject({ new: false })
    expect(await follows(fixture, ana)).toEqual([])
    // For him the link now only opens her Perfil.
    expect(
      await fixture.ok(readFriendInvite({ ...link, viewer: 'beto' })),
    ).toBeNull()
  })

  test('works for 7 days, and a new one takes its place after them', async () => {
    const { fixture, ana, beto, link } = await invited(useFixture())
    const read = { ...link, viewer: 'beto' }

    expect(
      await fixture.ok(readFriendInvite(read), on('2026-11-26')),
    ).not.toBeNull()
    expect(
      await fixture.ok(readFriendInvite(read), on('2026-11-27')),
    ).toBeNull()
    const late = await fail(
      fixture,
      acceptFriendInvite(link),
      on('2026-11-27'),
      beto.as,
    )
    expect(late.reason).toBe('invite_closed')

    const next = await fixture.ok(
      createFriendInvite({}),
      on('2026-11-27'),
      ana.as,
    )
    expect(next.token).not.toBe(link.token)
    expect(next.expiresOn).toBe('2026-12-04')
    expect(
      await fixture.ok(readFriendInvite(read), on('2026-11-27')),
    ).toBeNull()
  })

  test('stops when she cancels it, and the next one is another', async () => {
    const { fixture, ana, beto, link } = await invited(useFixture())
    expect(await fixture.ok(cancelFriendInvite({}), {}, ana.as)).toEqual({
      cancelled: true,
    })
    expect(
      await fixture.ok(readFriendInvite({ ...link, viewer: null })),
    ).toBeNull()
    const refused = await fail(fixture, acceptFriendInvite(link), {}, beto.as)
    expect(refused.reason).toBe('invite_closed')
    expect(await follows(fixture, ana)).toEqual([])
    expect(await fixture.ok(cancelFriendInvite({}), {}, ana.as)).toEqual({
      cancelled: false,
    })
    const next = await fixture.ok(createFriendInvite({}), {}, ana.as)
    expect(next.token).not.toBe(link.token)
  })

  test('needs her code: a wrong one, or hers on another Perfil, opens nothing', async () => {
    const { fixture, beto, link } = await invited(useFixture())
    const caio = await signUp(fixture, 'caio', 'Caio')
    const wrong = [
      { handle: 'ana', token: '' },
      { handle: 'ana', token: 'x'.repeat(43) },
      { handle: 'beto', token: link.token },
      { handle: '../people/ana', token: link.token },
    ]
    for (const other of wrong) {
      expect(
        await fixture.ok(readFriendInvite({ ...other, viewer: 'caio' })),
      ).toBeNull()
      const refused = await fail(
        fixture,
        acceptFriendInvite(other),
        {},
        caio.as,
      )
      expect(refused.reason).toBe('invite_closed')
      // What an error says may reach a log.
      expect(refused.message).not.toContain(link.token)
    }
    expect(link.token).toMatch(/^[\w-]{43}$/)
    expect(await follows(fixture, beto)).toEqual([])
  })

  test('a Bloqueio either way closes it as an ended one is closed', async () => {
    const { fixture, ana, beto, link } = await invited(useFixture())
    const caio = await signUp(fixture, 'caio', 'Caio')
    await fixture.ok(block({ handle: 'beto' }), {}, ana.as)
    await fixture.ok(block({ handle: 'ana' }), {}, caio.as)
    const errors = []
    for (const { person, as } of [beto, caio]) {
      expect(
        await fixture.ok(readFriendInvite({ ...link, viewer: person })),
      ).toBeNull()
      errors.push(await fail(fixture, acceptFriendInvite(link), {}, as))
    }
    await fixture.ok(cancelFriendInvite({}), {}, ana.as)
    const dani = await signUp(fixture, 'dani', 'Dani')
    const ended = await fail(fixture, acceptFriendInvite(link), {}, dani.as)
    expect(errors).toEqual([ended, ended])
    expect(await follows(fixture, ana)).toEqual([])
  })

  test('a Bloqueio undone does not bring back who had accepted', async () => {
    const { fixture, ana, beto, link } = await invited(useFixture())
    await fixture.ok(acceptFriendInvite(link), {}, beto.as)
    await fixture.ok(block({ handle: 'beto' }), {}, ana.as)
    await fixture.ok(unblock({ handle: 'beto' }), {}, ana.as)
    await fixture.ok(acceptFriendInvite(link), {}, beto.as)
    expect(await follows(fixture, ana)).toEqual([])
  })

  test('a closed Perfil makes none and stays closed to who has the link', async () => {
    const { fixture, ana, beto, link } = await invited(useFixture())
    await close(fixture, ana)
    expect(
      await fixture.ok(readFriendInvite({ ...link, viewer: 'beto' })),
    ).toBeNull()
    expect(
      (await fail(fixture, acceptFriendInvite(link), {}, beto.as)).reason,
    ).toBe('invite_closed')
    expect((await fixture.ok(friendInvite, {}, ana.as)).profile).toBe('closed')
    expect(
      (await fail(fixture, createFriendInvite({}), {}, ana.as)).reason,
    ).toBe('profile_closed')
  })

  test('a Perfil an admin hid makes none, and the admin accepts none', async () => {
    const { fixture, ana, link } = await invited(useFixture())
    const admin = await asAdmin(fixture)
    await fixture.ok(profileHide({ handle: 'ana', reason: 'spam' }), {}, admin)
    expect(
      await fixture.ok(readFriendInvite({ ...link, viewer: 'ana-admin' })),
    ).toBeNull()
    expect(
      (await fail(fixture, createFriendInvite({}), {}, ana.as)).reason,
    ).toBe('profile_hidden')
  })

  test('who accepts with a closed Perfil keeps it closed', async () => {
    const { fixture, ana, beto, link } = await invited(useFixture())
    await close(fixture, beto)
    await fixture.ok(acceptFriendInvite(link), {}, beto.as)
    expect(await follows(fixture, beto)).toEqual(['ana'])
    // She follows him, and reads nothing of him until he opens it.
    expect(await follows(fixture, ana)).toEqual([])
    await fixture.ok(
      setProfilePublic({ person: 'beto', public: true }),
      {},
      beto.as,
    )
    expect(await follows(fixture, ana)).toEqual(['beto'])
  })

  test('without a Conta, or as a child, nobody makes or accepts one; nor she her own', async () => {
    const { fixture, ana, link } = await invited(useFixture())
    for (const run of [createFriendInvite({}), acceptFriendInvite(link)])
      expect((await fail(fixture, run)).reason).toBe('no_account')
    expect(
      (await fail(fixture, acceptFriendInvite(link), {}, ana.as)).reason,
    ).toBe('invite_closed')
    expect(
      await fixture.ok(readFriendInvite({ ...link, viewer: 'ana' })),
    ).toBeNull()

    const kid = await signUp(fixture, 'kid', 'Kid')
    const file = 'people/kid.md'
    fixture.docs.write(
      file,
      fixture.docs
        .read(file)
        .replace(/^(?:dono|owner): true\n/m, '')
        .replace('---\n', '---\nbirth_year: 2016\n'),
    )
    for (const run of [createFriendInvite({}), acceptFriendInvite(link)])
      expect((await fail(fixture, run, {}, kid.as)).reason).toBe('child')
  })

  test('stops working when who made it turns out to be a child', async () => {
    const { fixture, beto, link } = await invited(useFixture())
    const file = 'people/ana.md'
    fixture.docs.write(
      file,
      fixture.docs.read(file).replace(/^---\n/, '---\nbirth_year: 2015\n'),
    )
    expect(
      await fixture.ok(readFriendInvite({ ...link, viewer: null })),
    ).toBeNull()
    expect(
      (await fail(fixture, acceptFriendInvite(link), {}, beto.as)).reason,
    ).toBe('invite_closed')
  })

  test('goes in Baixar meus dados, and only in hers', async () => {
    const { fixture, ana, beto, link } = await invited(useFixture())
    await fixture.ok(acceptFriendInvite(link), {}, beto.as)
    const zipOf = async ({ account }: Conta) =>
      unzipStored((await fixture.ok(exportMyData({ account }))).content)
    const mine = (await zipOf(ana)).get('invites/ana.md')
    expect(new TextDecoder().decode(mine)).toContain('beto')
    expect((await zipOf(beto)).has('invites/ana.md')).toBe(false)
  })

  test.skipIf(!onSqlite)(
    'goes with Excluir minha conta, and so does her name in another’s',
    async () => {
      const { fixture, ana, beto, link } = await invited(useFixture())
      await fixture.ok(acceptFriendInvite(link), {}, beto.as)
      await fixture.ok(createFriendInvite({}), {}, beto.as)
      await fixture.ok(deleteMyAccount({ confirm: 'beto' }), {}, beto.as)
      expect(fixture.docs.exists('invites/beto.md')).toBe(false)
      expect(fixture.docs.read('invites/ana.md')).not.toContain('beto')
      await fixture.ok(deleteMyAccount({ confirm: 'ana' }), {}, ana.as)
      expect(
        await fixture.ok(readFriendInvite({ ...link, viewer: null })),
      ).toBeNull()
    },
  )
})
