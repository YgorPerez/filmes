import { expect, test } from 'vite-plus/test'
import { listCreate, setProfilePin, signIn } from '@filmes/engine'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { pairedDevice, tvOwner } from '../../test/finder'
import type {
  HistoryView,
  ListPageView,
  ProfileView,
} from '@filmes/finder/social-views'

/** A paired TV, and Bruno with his own Conta, a public Lista and a private one. */
async function withLists(fixture: Fixture) {
  const device = await pairedDevice(fixture)
  const { engine } = device
  const signed = await engine.run(signIn({ ...tvOwner, sub: 'bruno' }))
  if (signed.exitCode !== 0 || signed.output?.kind !== 'account')
    throw new Error('no account')
  const as = { owner: 'bruno', account: signed.output.account }
  const made = async (input: Parameters<typeof listCreate>[0]) => {
    const done = await engine.run(listCreate(input), as)
    if (done.exitCode !== 0) throw new Error('no list')
    return done.output.id
  }
  const open = await made({ title: 'Faróis', items: [{ film: 'tt9000101' }] })
  const secret = await made({ title: 'Rascunho', visibility: 'private' })
  return { ...device, open, secret }
}

test('Finder TV: her Perfil as her followers see it, with her public Listas and Histórico, never a private one (#2155)', async () => {
  const { api, deviceToken, engine, open, secret } =
    await withLists(useFixture())
  const reply = await api('perfil', deviceToken, { person: 'bruno' })
  expect(reply.status).toBe(200)
  const page = (await reply.json()) as ProfileView & {
    history: HistoryView | null
  }
  expect(page.profile).toMatchObject({ handle: 'bruno', name: 'Bruno' })
  expect(page.asFollower).toBe('open')
  expect(page.lists.map((list) => list.title)).toEqual(['Faróis'])
  expect(page.history?.items.every((w) => w.visibility === 'public')).toBe(true)

  const list = await api('lista', deviceToken, { person: 'bruno', id: open })
  expect(list.status).toBe(200)
  const opened = (await list.json()) as ListPageView
  expect(opened.list.items.map((item) => item.film)).toEqual(['tt9000101'])
  expect(opened.covers).toHaveProperty('tt9000101')
  expect(
    (await api('lista', deviceToken, { person: 'bruno', id: secret })).status,
  ).toBe(404)
  expect((await api('perfil', deviceToken, { person: 'ninguem' })).status).toBe(
    400,
  )
  expect((await api('lista', deviceToken, { person: 'bruno' })).status).toBe(
    400,
  )

  const pinned = await engine.run(setProfilePin('bruno', '0123'), {
    owner: 'bruno',
  })
  expect(pinned.exitCode).toBe(0)
  expect((await api('perfil', deviceToken, { person: 'bruno' })).status).toBe(
    403,
  )
})
