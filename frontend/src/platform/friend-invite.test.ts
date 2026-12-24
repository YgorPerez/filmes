import { join } from 'node:path'
import { onTestFinished, expect, test, vi } from 'vite-plus/test'
import { following, makeEngine, setProfilePublic } from '@filmes/engine'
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
    const owner = { person, name, email, admin: false }
    return {
      owner,
      engine: asHolder(engine, { account: done.output.account, owner }),
    }
  }
  return {
    site,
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
  })
  expect(
    await acceptInvite(beto.engine, beto.owner, link, site.database),
  ).toEqual({ accepted: 'Ana' })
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
      await acceptInvite(beto.engine, beto.owner, link, site.database),
    ).toEqual({ refused: 'ended' })
  }
  await cancelInvite(ana.engine, ana.owner)
  await acceptInvite(
    beto.engine,
    beto.owner,
    { handle: 'ana', key },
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
