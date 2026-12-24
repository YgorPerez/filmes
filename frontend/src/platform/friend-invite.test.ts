import { join } from 'node:path'
import { onTestFinished, expect, test, vi } from 'vite-plus/test'
import {
  claimByLink,
  createClaimLink,
  following,
  isPublic,
  makeEngine,
  personCreate,
  setProfilePublic,
} from '@filmes/engine'
import { inviteKeyOf } from '@filmes/finder/friend-invite'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { signedUp } from '../../../packages/engine/test/consent.ts'
import { tvOrigin } from '../../test/finder'
import { asHolder } from './finder-cursors'
import {
  acceptInvite,
  cancelInvite,
  inviterOf,
  inviteView,
  makeInvite,
} from './friend-invite'

/** Two Contas, each with her engine, as the site's requests run. */
async function friends(fixture: Fixture) {
  const database = join(fixture.root, 'auth.sqlite')
  const engine = makeEngine(fixture.vars)
  onTestFinished(engine.dispose)
  const site = { database, origin: tvOrigin }
  const signUp = async (person: string, name: string) => {
    const email = `${person}@example.org`
    const done = await engine.run(signedUp({ email, name, sub: person }))
    if (done.exitCode !== 0 || done.output?.kind !== 'account')
      throw new Error('no account')
    const owner = {
      person: done.output.login.person,
      name,
      email,
      admin: false,
    }
    return {
      owner,
      engine: asHolder(engine, { account: done.output.account, owner }),
    }
  }
  return {
    engine,
    site,
    signUp,
    ana: await signUp('ana', 'Ana'),
    beto: await signUp('beto', 'Beto'),
  }
}

const keyOf = (url: string) => inviteKeyOf(new URL(url).hash)!

test('her link carries the code after the #, and accepting it makes both follow', async () => {
  const { site, ana, beto } = await friends(useFixture())
  const made = await makeInvite(ana.engine, ana.owner, site, false)
  if (!made?.live) throw new Error('no invite')
  const url = new URL(made.live.url)
  // What a browser sends to the server says nothing of the code.
  expect(url.href.slice(0, -url.hash.length)).toBe(`${tvOrigin}/u/ana`)
  expect(made.live.lastDay).toBe('2026-11-26')
  expect(await inviteView(ana.engine, ana.owner, site)).toEqual(made)

  const link = { handle: 'ana', key: keyOf(made.live.url) }
  expect(await inviterOf(beto.engine, link, null, site.database)).toEqual({
    handle: 'ana',
    name: 'Ana',
    closed: false,
  })
  expect(
    await acceptInvite(
      beto.engine,
      beto.owner,
      { ...link, open: false },
      site.database,
    ),
  ).toEqual({ accepted: 'Ana', mutual: true })
  const seen = await ana.engine.run(following({ handle: 'ana', viewer: 'ana' }))
  expect(seen.exitCode === 0 && seen.output.people[0]?.handle).toBe('beto')

  expect(await cancelInvite(ana.engine, ana.owner)).toBe(true)
  expect(await inviterOf(beto.engine, link, null, site.database)).toBeNull()
})

test('a code the site did not sign for her is refused, and no error or log says it', async () => {
  const { site, ana, beto } = await friends(useFixture())
  const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)
  onTestFinished(() => logged.mockRestore())
  const made = await makeInvite(ana.engine, ana.owner, site, false)
  if (!made?.live) throw new Error('no invite')
  const key = keyOf(made.live.url)
  const [token = '', signature = ''] = key.split('.')
  const forged = [
    { handle: 'ana', key: `${token}.${'A'.repeat(43)}` },
    { handle: 'ana', key: `${signature}.${token}` },
    { handle: 'beto', key },
    { handle: 'ana', key: token },
  ]
  for (const link of forged) {
    expect(await inviterOf(beto.engine, link, 'beto', site.database)).toBeNull()
    expect(
      await acceptInvite(
        beto.engine,
        beto.owner,
        { ...link, open: true },
        site.database,
      ),
    ).toEqual({ refused: 'ended' })
  }
  await cancelInvite(ana.engine, ana.owner)
  await acceptInvite(
    beto.engine,
    beto.owner,
    { handle: 'ana', key, open: false },
    site.database,
  )
  expect(JSON.stringify(logged.mock.calls)).not.toContain(token)
})

test('a closed Perfil opens only when she says so, and then goes on to the invite', async () => {
  const { site, ana } = await friends(useFixture())
  const closed = await ana.engine.run(
    setProfilePublic({ person: 'ana', public: false }),
  )
  expect(closed.exitCode).toBe(0)
  expect(await makeInvite(ana.engine, ana.owner, site, false)).toEqual({
    profile: 'closed',
    live: null,
  })
  expect(await makeInvite(ana.engine, ana.owner, site, true)).toMatchObject({
    profile: 'open',
    live: { lastDay: '2026-11-26' },
  })
})

test('who accepts with a closed Perfil follows alone, or opens it and both follow', async () => {
  const { site, ana, beto } = await friends(useFixture())
  const made = await makeInvite(ana.engine, ana.owner, site, false)
  if (!made?.live) throw new Error('no invite')
  const link = { handle: 'ana', key: keyOf(made.live.url) }
  await beto.engine.run(setProfilePublic({ person: 'beto', public: false }))
  const open = async () => {
    const read = await beto.engine.run(isPublic('beto'))
    return read.exitCode === 0 && read.output
  }
  const accept = (key: string, opens: boolean) =>
    acceptInvite(
      beto.engine,
      beto.owner,
      { ...link, key, open: opens },
      site.database,
    )
  expect(
    await inviterOf(beto.engine, link, 'beto', site.database),
  ).toMatchObject({ closed: true })
  // An invite that does not work opens nothing.
  expect(await accept(`${'x'.repeat(43)}.${'y'.repeat(43)}`, true)).toEqual({
    refused: 'ended',
  })
  expect(await open()).toBe(false)
  expect(await accept(link.key, false)).toEqual({
    accepted: 'Ana',
    mutual: false,
  })
  expect(await open()).toBe(false)

  await cancelInvite(ana.engine, ana.owner)
  const next = await makeInvite(ana.engine, ana.owner, site, false)
  if (!next?.live) throw new Error('no invite')
  expect(await accept(keyOf(next.live.url), true)).toEqual({
    accepted: 'Ana',
    mutual: true,
  })
  expect(await open()).toBe(true)
})

test('her link is hers alone: whoever has the slug later did not make it', async () => {
  const fixture = useFixture()
  const { engine, site, ana, beto, signUp } = await friends(fixture)
  const made = await makeInvite(ana.engine, ana.owner, site, false)
  if (!made?.live) throw new Error('no invite')
  const link = { handle: 'ana', key: keyOf(made.live.url) }
  const kept = fixture.docs.read('invites/ana.md')
  // Ana claims another Pessoa, and someone new gets her address.
  await beto.engine.run(personCreate({ name: 'Zoe' }))
  const handed = await beto.engine.run(createClaimLink({ person: 'zoe' }))
  if (handed.exitCode !== 0) throw new Error('no claim link')
  await engine.run(
    claimByLink({
      token: handed.output.token,
      identity: { sub: 'ana', email: ana.owner.email, name: 'Ana' },
    }),
  )
  expect(fixture.docs.exists('people/ana.md')).toBe(false)
  const next = await signUp('another', 'Ana')
  expect(next.owner.person).toBe('ana')
  // Even with the same document back in its place.
  fixture.docs.write('invites/ana.md', kept)
  expect(await inviterOf(beto.engine, link, 'beto', site.database)).toBeNull()
})
