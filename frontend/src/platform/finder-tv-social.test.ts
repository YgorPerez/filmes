import { expect, test } from 'vite-plus/test'
import { listCreate, signIn } from '@filmes/engine'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { pairedDevice, protectedPair, tvOwner } from '../../test/finder'
import type {
  HistoryView,
  ListView,
  ProfileView,
} from '@filmes/finder/social-views'

/** The Casa's TV with Bruno's Conta: a public Lista and a private one. */
async function pairedWithLists(fixture: Fixture) {
  const tv = await pairedDevice(fixture)
  const done = await tv.engine.run(signIn({ ...tvOwner, sub: 'bruno' }))
  if (done.exitCode !== 0 || done.output?.kind !== 'account')
    throw new Error('no account')
  const as = { owner: 'bruno', account: done.output.account }
  const make = async (input: Parameters<typeof listCreate>[0]) => {
    const made = await tv.engine.run(listCreate(input), as)
    if (made.exitCode !== 0) throw new Error('no list')
    return made.output.id
  }
  const shown = await make({
    title: 'Faróis',
    items: [{ film: 'tt9000101', note: 'O melhor' }],
  })
  const hidden = await make({ title: 'Rascunho', visibility: 'private' })
  return { ...tv, shown, hidden }
}

test('TV: her Perfil and Listas as her followers see them, never what only she sees (#2155)', async () => {
  const { api, deviceToken, shown, hidden } =
    await pairedWithLists(useFixture())
  const reply = await api('perfil', deviceToken, { person: 'bruno' })
  expect(reply.status).toBe(200)
  const { profile, history } = (await reply.json()) as {
    profile: ProfileView
    history: HistoryView
  }
  expect(profile.profile).toMatchObject({ handle: 'bruno', name: 'Bruno' })
  expect(profile.lists.map((list) => list.title)).toEqual(['Faróis'])
  expect(Array.isArray(history.items)).toBe(true)

  const list = await api('lista', deviceToken, { person: 'bruno', id: shown })
  expect(list.status).toBe(200)
  expect((await list.json()) as ListView).toMatchObject({
    name: 'Bruno',
    list: { title: 'Faróis', items: [{ film: 'tt9000101', note: 'O melhor' }] },
  })
  // The public preview cannot open a private Lista by id.
  expect(
    (await api('lista', deviceToken, { person: 'bruno', id: hidden })).status,
  ).toBe(404)
  // A profile outside the Casa, or a malformed body, is refused.
  expect(
    (await api('perfil', deviceToken, { person: 'ninguem' })).status,
  ).toBeGreaterThanOrEqual(400)
  expect((await api('lista', deviceToken, { person: 'bruno' })).status).toBe(
    400,
  )
})

test('TV: a locked profile opens neither its Perfil nor its Listas without the PIN (#2155)', async () => {
  const { api, partial } = await protectedPair(useFixture())
  expect(
    (await api('perfil', partial, { person: 'iara', personal: true })).status,
  ).toBe(403)
  expect((await api('perfil', partial, { person: 'iara' })).status).toBe(403)
  expect(
    (await api('lista', partial, { person: 'iara', id: '0123456789' })).status,
  ).toBe(403)
})

test('Você opens private lists for the unlocked viewer only, separately from the public preview', async () => {
  const { api, deviceToken, hidden } = await pairedWithLists(useFixture())
  const body = { person: 'bruno', personal: true }
  const page = await api('perfil', deviceToken, body)
  expect(await page.json()).toMatchObject({
    profile: {
      lists: expect.arrayContaining([
        expect.objectContaining({ title: 'Rascunho' }),
      ]),
    },
  })
  expect(
    (await api('lista', deviceToken, { ...body, id: hidden })).status,
  ).toBe(200)
  expect(
    (await api('perfil', deviceToken, { ...body, person: 'ninguém' })).status,
  ).toBe(400)
})
