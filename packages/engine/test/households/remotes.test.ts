import { expect, test } from 'vite-plus/test'
import {
  addHouseholdMember,
  forgetRemote,
  householdTvs,
  nameDevice,
  pairTv,
  rememberRemote,
  removeHouseholdMember,
  removeUncollectedDevice,
  revokeTv,
  setHouseholdLogin,
  signInDevice,
  signOutDevice,
  tvRemotes,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { asBruno, CASA, casa, refuses } from './support.ts'

const credentials = ['sala-azul', 'uma senha comprida'] as const

async function rememberedPhone(f: Fixture) {
  const tv = await asBruno(f, pairTv(CASA, true))
  const phone = await asBruno(f, pairTv(CASA))
  await f.ok(nameDevice(phone.deviceToken, 'Celular da sala'))
  await f.ok(rememberRemote(tv.deviceToken, phone.id, 'iara'))
  const list = async () => (await f.ok(tvRemotes(tv.deviceToken))).remotes
  return { tv, phone, list }
}

test('a TV remembers each phone by its own name, through renames and later pairings', async () => {
  const f = useFixture()
  const { tv, phone, list } = await rememberedPhone(f)
  const other = await asBruno(f, pairTv(CASA))
  await f.ok(rememberRemote(tv.deviceToken, other.id, 'bruno'))
  await f.ok(nameDevice(tv.deviceToken, 'TV da sala'))
  await f.ok(nameDevice(phone.deviceToken, 'Celular novo'))
  const saved = await f.ok(tvRemotes(tv.deviceToken))
  expect(saved).toMatchObject({
    id: tv.id,
    household: CASA,
    deviceName: 'TV da sala',
  })
  expect(saved.members).toContain('iara')
  expect(await list()).toEqual([
    { id: phone.id, name: 'Celular novo', person: 'iara' },
    { id: other.id, name: 'Celular de Bruno', person: 'bruno' },
  ])
  await f.ok(forgetRemote(tv.deviceToken, phone.id))
  expect((await list()).map((r) => r.id)).toEqual([other.id])
})

test('two TVs of the Casa with one name are told apart by the end of their ids', async () => {
  const f = useFixture()
  const [first, second, kitchen] = [
    await asBruno(f, pairTv(CASA, true)),
    await asBruno(f, pairTv(CASA, true)),
    await asBruno(f, pairTv(CASA, true)),
  ]
  const phone = await asBruno(f, pairTv(CASA))
  const name = async (tv: typeof first) =>
    (await f.ok(tvRemotes(tv.deviceToken))).deviceName
  for (const each of [first, phone])
    await f.ok(nameDevice(each.deviceToken, 'Google TV'))
  await f.ok(nameDevice(kitchen.deviceToken, 'TV da cozinha'))
  // A phone is not in the list of TVs.
  expect(await name(first)).toBe('Google TV')
  await f.ok(nameDevice(second.deviceToken, 'Google TV'))
  for (const tv of [first, second])
    expect(await name(tv)).toBe('Google TV · ' + tv.id.slice(-4).toUpperCase())
  expect(await name(kitchen)).toBe('TV da cozinha')
})

test('a TV remembers only a phone and a person of its Casa', async () => {
  const f = useFixture()
  const { tv, phone, list } = await rememberedPhone(f)
  const secondTv = await asBruno(f, pairTv(CASA, true))
  const attempts: [string, string][] = [
    ['0123456789abcdef', 'iara'],
    [phone.id, 'vera'],
    [tv.id, 'iara'],
    [secondTv.id, 'iara'],
  ]
  for (const [id, person] of attempts)
    await refuses(f.run(rememberRemote(tv.deviceToken, id, person)))
  await refuses(f.run(rememberRemote('casa-do-bruno.x', phone.id, 'iara')))
  expect(await list()).toHaveLength(1)
})

test('leaving the Casa forgets the phone, and coming back does not bring it', async () => {
  const f = useFixture()
  const { list } = await rememberedPhone(f)
  await asBruno(f, removeHouseholdMember({ ...casa, person: 'iara' }))
  expect(await list()).toEqual([])
  await asBruno(f, addHouseholdMember({ ...casa, person: 'iara' }))
  expect(await list()).toEqual([])
})

test('a phone that signs out, or loses its access to the Casa, is forgotten', async () => {
  const f = useFixture()
  const { tv, phone, list } = await rememberedPhone(f)
  await f.ok(signOutDevice(phone.deviceToken))
  expect(await list()).toEqual([])
  await asBruno(f, setHouseholdLogin(CASA, ...credentials))
  const shared = await f.ok(signInDevice(...credentials))
  await f.ok(rememberRemote(tv.deviceToken, shared.id, 'iara'))
  expect(await list()).toHaveLength(1)
  await asBruno(f, setHouseholdLogin(CASA, ...credentials))
  expect(await list()).toEqual([])
})

test('the server takes out a device nobody collected, that one alone', async () => {
  const f = useFixture()
  const { tv, phone, list } = await rememberedPhone(f)
  await f.ok(removeUncollectedDevice('casa-que-saiu', phone.id))
  await f.ok(removeUncollectedDevice(CASA, phone.id))
  await f.ok(removeUncollectedDevice(CASA, phone.id))
  expect(await list()).toEqual([])
  const left = await asBruno(f, householdTvs(CASA))
  expect(left.map(({ id }) => id)).toEqual([tv.id])
})

test('a TV signed in with the Casa password remembers phones until it is disconnected', async () => {
  const f = useFixture()
  await asBruno(f, setHouseholdLogin(CASA, ...credentials))
  const tv = await f.ok(signInDevice(...credentials, true))
  const phone = await asBruno(f, pairTv(CASA))
  await f.ok(rememberRemote(tv.deviceToken, phone.id, 'iara'))
  expect((await f.ok(tvRemotes(tv.deviceToken))).remotes).toHaveLength(1)
  await asBruno(f, revokeTv(CASA, tv.id))
  await refuses(f.run(tvRemotes(tv.deviceToken)))
})

test('a TV remembers a signed-in browser of a member, until it is removed or she leaves the Casa', async () => {
  const f = useFixture()
  const { tv, phone, list } = await rememberedPhone(f)
  const browser = 'browser-0123456789abcdef'
  await f.ok(rememberRemote(tv.deviceToken, browser, 'bruno'))
  await f.ok(nameDevice(tv.deviceToken, 'TV da sala'))
  expect(await list()).toEqual([
    { id: phone.id, name: 'Celular da sala', person: 'iara' },
    { id: browser, name: 'Navegador de Bruno', person: 'bruno' },
  ])
  await refuses(f.run(rememberRemote(tv.deviceToken, browser, 'vera')))
  await refuses(f.run(rememberRemote(tv.deviceToken, 'browser-x', 'bruno')))
  await f.ok(forgetRemote(tv.deviceToken, browser))
  expect(await list()).toHaveLength(1)
  await f.ok(rememberRemote(tv.deviceToken, browser, 'iara'))
  await asBruno(f, removeHouseholdMember({ ...casa, person: 'iara' }))
  expect(await list()).toEqual([])
})
