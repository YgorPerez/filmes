// The Aviso to whom someone put in a Casa (#3671): its members open her whole
// profile from then on, and nobody asked her.

import { expect, test } from 'vite-plus/test'
import {
  addHouseholdMember,
  createHousehold,
  dueNotifications,
  removeHouseholdMember,
  sendNewcomers,
  pushSubscriptions,
  setProfilePin,
  setPushKinds,
  subscribePush,
  type Notification,
  type NotificationSend,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { AS_BRUNO, casa, signUp } from './support.ts'

async function told(f: Fixture) {
  const got: Notification[] = []
  const send: NotificationSend = (notification) => {
    got.push(notification)
    return Promise.resolve('sent')
  }
  await f.ok(sendNewcomers(send))
  return got.map(({ person, title, body, target }) => ({
    person,
    title,
    body,
    target,
  }))
}

const browser = (person: string) => ({
  endpoint: `https://push/${person}`,
  keys: { p256dh: 'key', auth: 'auth' },
  device: 'Chrome no Android',
})

async function people(f: Fixture) {
  await signUp(f, 'bruno', 'Bruno')
  const { account } = await signUp(f, 'vera', 'Vera')
  for (const person of ['bruno', 'vera', 'rosa'])
    await f.ok(subscribePush(person, browser(person)))
  return { account }
}

test('whoever has a Conta and is put in a Casa learns it once: who, where and how to close', async () => {
  const f = useFixture()
  await people(f)
  await f.ok(addHouseholdMember({ ...casa, person: 'vera' }), {}, AS_BRUNO)
  // Rosa has no Conta: whoever keeps her profile put her there.
  await f.ok(addHouseholdMember({ ...casa, person: 'rosa' }), {}, AS_BRUNO)
  expect(await told(f)).toEqual([
    {
      person: 'vera',
      title: 'Bruno pôs você na Casa "Casa do Bruno"',
      body: 'Quem é desta Casa abre seu perfil inteiro. Crie um PIN para fechar.',
      target: 'pin',
    },
  ])
  // Put again where she already is, she hears nothing.
  await f.ok(addHouseholdMember({ ...casa, person: 'vera' }), {}, AS_BRUNO)
  expect(await told(f)).toEqual([])
})

test('a new Casa tells whom it brings, not who made it, and one with a PIN is told what it does', async () => {
  const f = useFixture()
  const { account } = await people(f)
  await f.ok(setProfilePin('vera', '0482'), {}, { account })
  await f.ok(
    createHousehold({ name: 'Praia', members: ['vera'] }),
    {},
    AS_BRUNO,
  )
  expect(await told(f)).toEqual([
    {
      person: 'vera',
      title: 'Bruno pôs você na Casa "Praia"',
      body: 'Quem é desta Casa abre seu perfil inteiro com o seu PIN.',
      target: 'pin',
    },
  ])
})

test('whoever gets her Conta or her browser later is told then', async () => {
  const f = useFixture()
  await signUp(f, 'bruno', 'Bruno')
  await f.ok(addHouseholdMember({ ...casa, person: 'vera' }), {}, AS_BRUNO)
  expect(await told(f)).toEqual([])
  await signUp(f, 'vera', 'Vera')
  expect(await told(f)).toEqual([])
  await f.ok(subscribePush('vera', browser('vera')))
  expect(await told(f)).toMatchObject([
    { person: 'vera', title: 'Bruno pôs você na Casa "Casa do Bruno"' },
  ])
  expect(await told(f)).toEqual([])
})

test('a browser that chose its kinds before this one takes it, until she turns it off', async () => {
  const f = useFixture()
  await people(f)
  const file = 'push/vera.json'
  const chose = (more: object) =>
    f.docs.write(
      file,
      JSON.stringify([
        { ...browser('vera'), created_on: '2026-11-01', ...more },
      ]),
    )
  const kinds = async () =>
    (await f.ok(pushSubscriptions('vera'))).map((one) => one.kinds)
  chose({ kinds: ['reminder'] })
  expect(await kinds()).toEqual([
    ['reminder', 'newcomer', 'release', 'episode', 'keyRequest'],
  ])
  // All off is all off.
  chose({ kinds: [] })
  expect(await kinds()).toEqual([[]])
  const { endpoint } = browser('vera')
  await f.ok(setPushKinds('vera', endpoint, ['reminder']))
  expect(await kinds()).toEqual([['reminder']])
  // The browser that subscribes again keeps what she chose.
  await f.ok(subscribePush('vera', browser('vera')))
  expect(await kinds()).toEqual([['reminder']])
  await f.ok(addHouseholdMember({ ...casa, person: 'vera' }), {}, AS_BRUNO)
  expect(await told(f)).toEqual([])
})

test('what was not sent goes the next day, unless she has left by then', async () => {
  const f = useFixture()
  await people(f)
  const add = () =>
    f.ok(addHouseholdMember({ ...casa, person: 'vera' }), {}, AS_BRUNO)
  await add()
  await f.ok(removeHouseholdMember({ ...casa, person: 'vera' }), {}, AS_BRUNO)
  expect(await f.ok(dueNotifications('newcomer'))).toEqual([])
  await add()
  expect(await f.ok(dueNotifications('newcomer'))).toMatchObject([
    { person: 'vera' },
  ])
  expect(await f.ok(dueNotifications('newcomer'))).toEqual([])
})
