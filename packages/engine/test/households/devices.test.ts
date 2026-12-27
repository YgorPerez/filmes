import { expect, test } from 'vite-plus/test'
import {
  disconnectUnused,
  householdTvs,
  isTvPage,
  nameDevice,
  openDevice,
  pairSignedIn,
  pairTv,
  setHouseholdLogin,
  signInDevice,
  signInHousehold,
  tvProfiles,
} from '../../src/index.ts'
import { useFixture } from '../fixture.ts'
import { AS_VERA, CASA, asBruno, refuses } from './support.ts'

// A Casa's Aparelhos (#3204): one entry a phone, the last day it opened, and
// the ones to clean.

const PHONE = 'a'.repeat(64)
const TWIN = 'b'.repeat(64)
const on = (day: string) => ({ FILMES_HOJE: day })

test('a phone that enters again replaces its own entry, keeps its name, and no other phone’s', async () => {
  const f = useFixture()
  const access = ['sala-azul', 'uma senha de teste'] as const
  await asBruno(f, setHouseholdLogin(CASA, ...access))
  const first = await asBruno(f, pairTv(CASA, false, PHONE))
  await f.ok(nameDevice(first.deviceToken, 'Celular da Iara'))
  const twin = await asBruno(f, pairTv(CASA, false, TWIN))
  const unknown = await asBruno(f, pairTv(CASA))

  // By the Casa's password this time: still the same phone.
  const again = await f.ok(signInDevice(...access, false, PHONE))
  await refuses(f.run(tvProfiles(first.deviceToken)))
  const listed = await asBruno(f, householdTvs(CASA))
  expect(listed.map((d) => d.id).toSorted()).toEqual(
    [again.id, twin.id, unknown.id].toSorted(),
  )
  expect(listed.find((d) => d.id === again.id)).toHaveProperty(
    'name',
    'Celular da Iara',
  )
  // Neither the phone's identity nor its hash is shown, and what it sent is
  // not kept as it came.
  expect(JSON.stringify(listed)).not.toMatch(/installation/)
  expect(f.docs.read(`households/${CASA}.md`)).not.toContain(PHONE)
  await refuses(f.run(signInDevice(...access, false, 'not a hash')))
})

test('a phone connected before it said who it is, is known from its next opening', async () => {
  const f = useFixture()
  const old = await asBruno(f, pairTv(CASA))
  await f.ok(openDevice(old.deviceToken, PHONE))
  const again = await asBruno(f, pairTv(CASA, false, PHONE))
  expect(await asBruno(f, householdTvs(CASA))).toMatchObject([{ id: again.id }])
})

test('an opening records the day, and only the ones asked and unused for 30 days are disconnected', async () => {
  const f = useFixture()
  const pair = () => f.ok(pairTv(CASA), on('2027-01-02'), { owner: 'bruno' })
  const idle = await pair()
  const kept = await pair()
  const used = await pair()
  await f.ok(openDevice(idle.deviceToken), on('2027-01-10'))
  await f.ok(openDevice(kept.deviceToken), on('2027-01-10'))
  await f.ok(openDevice(used.deviceToken), on('2027-01-11'))
  const list = (day: string) =>
    f.ok(householdTvs(CASA), on(day), { owner: 'bruno' })

  expect((await list('2027-02-08')).some((d) => d.unused)).toBe(false)
  expect(await list('2027-02-09')).toMatchObject([
    { id: idle.id, usedOn: '2027-01-10', unused: true },
    { id: kept.id, unused: true },
    { id: used.id, usedOn: '2027-01-11' },
  ])

  const clean = disconnectUnused(CASA, [idle.id, used.id])
  await refuses(f.run(clean, on('2027-02-09'), AS_VERA))
  expect(await f.ok(clean, on('2027-02-09'), { owner: 'bruno' })).toEqual({
    disconnected: 1,
  })
  expect((await list('2027-02-09')).map((d) => d.id)).toEqual([
    kept.id,
    used.id,
  ])
  await refuses(f.run(tvProfiles(idle.deviceToken)))
})

test('a device whose use was never recorded is not called unused before 30 days of recording', async () => {
  const f = useFixture()
  await f.ok(pairTv(CASA), on('2026-06-01'), { owner: 'bruno' })
  const list = (day: string) =>
    f.ok(householdTvs(CASA), on(day), { owner: 'bruno' })
  expect((await list('2027-01-21'))[0]).not.toHaveProperty('unused')
  expect((await list('2027-01-21'))[0]).not.toHaveProperty('usedOn')
  expect((await list('2027-01-22'))[0]).toHaveProperty('unused', true)
})

test('past 128 devices by the Casa’s password or link, the one unused for longest leaves, and never one a Dono connected', async () => {
  const f = useFixture()
  const access = ['sala-azul', 'uma senha de teste'] as const
  await asBruno(f, setHouseholdLogin(CASA, ...access))
  const signedIn = await f.ok(signInHousehold(...access))
  const enter = (day: string) => f.ok(pairSignedIn(signedIn), on(day))
  const connected = await asBruno(f, pairTv(CASA))
  const used = await enter('2026-11-20')
  const unused = await enter('2026-11-20')
  await f.ok(openDevice(used.deviceToken), on('2026-11-22'))
  for (let i = 0; i < 126; i++) await enter('2026-11-21')
  expect(await asBruno(f, householdTvs(CASA))).toHaveLength(129)

  const last = await enter('2026-11-22')
  const ids = (await asBruno(f, householdTvs(CASA))).map((d) => d.id)
  expect(ids).toHaveLength(129)
  expect(ids).not.toContain(unused.id)
  expect(ids).toEqual(expect.arrayContaining([connected.id, used.id, last.id]))
}, 60_000)

test('a TV confirmed by a browser of the Casa leaves with the password it entered by, and only of that Casa (#4068)', async () => {
  const f = useFixture()
  const access = ['sala-azul', 'uma senha de teste'] as const
  await asBruno(f, setHouseholdLogin(CASA, ...access))
  const browser = await f.ok(signInHousehold(...access))
  const page = await f.ok(
    pairSignedIn(browser, true, undefined, undefined, true),
  )
  const mine = await asBruno(f, pairTv(CASA, true, undefined, true))
  expect((await f.ok(isTvPage(page.deviceToken))).web).toBe(true)
  expect(await f.ok(tvProfiles(page.deviceToken))).toMatchObject({
    household: CASA,
    target: true,
  })

  await asBruno(f, setHouseholdLogin(CASA, 'sala-azul', 'outra senha'))
  await refuses(f.run(tvProfiles(page.deviceToken)))
  await f.ok(tvProfiles(mine.deviceToken))
  // The browser itself is out too.
  await refuses(f.run(pairSignedIn(browser, true, undefined, undefined, true)))
})

test('a TV that pairs again in a full Casa takes its own place, and pushes no other TV out (#4068)', async () => {
  const f = useFixture()
  const access = ['sala-azul', 'uma senha de teste'] as const
  await asBruno(f, setHouseholdLogin(CASA, ...access))
  const browser = await f.ok(signInHousehold(...access))
  const enter = (day: string, installation?: string) =>
    f.ok(pairSignedIn(browser, true, installation), on(day))
  const oldest = await enter('2026-11-20')
  const again = await enter('2026-11-21', TWIN)
  for (let i = 0; i < 126; i++) await enter('2026-11-21')
  const last = await enter('2026-11-22', TWIN)
  const ids = (await asBruno(f, householdTvs(CASA))).map((d) => d.id)
  expect(ids).toHaveLength(128)
  expect(ids).toEqual(expect.arrayContaining([oldest.id, last.id]))
  expect(ids).not.toContain(again.id)
}, 60_000)

test("only the page of a TV's browser is one, as it was paired, and it stays one (#4026)", async () => {
  const f = useFixture()
  const page = await asBruno(f, pairTv(CASA, true, undefined, true))
  const app = await asBruno(f, pairTv(CASA, true))
  const phone = await asBruno(f, pairTv(CASA, false, PHONE))
  // Each of these writes the grant again.
  await f.ok(nameDevice(page.deviceToken, 'Navegador da TV LG'))
  await f.ok(openDevice(page.deviceToken), on('2027-01-02'))
  const is = async (token: string) => (await f.ok(isTvPage(token))).web
  expect(await is(page.deviceToken)).toBe(true)
  expect(await is(app.deviceToken)).toBe(false)
  expect(await is(phone.deviceToken)).toBe(false)
  await refuses(f.run(isTvPage(CASA + '.' + 'a'.repeat(43))))
})

/** The Casa's document as the version before the page of a TV writes it: of
 * each TV it knows these fields, and drops the rest. */
const olderWriter = (document: string) => {
  const known = /^(?:hash|name|target|shared|paired_on|used_on|installation):/
  return document.replaceAll(
    /^( {2}[\w-]+: )\{(hash: .*)\}$/gm,
    (_, id: string, fields: string) =>
      `${id}{${fields
        .split(', ')
        .filter((field) => known.test(field))
        .join(', ')}}`,
  )
}

test("the page of a TV's browser is still one after a rollback wrote the Casa and the version came back (#4020)", async () => {
  const f = useFixture()
  const page = await asBruno(f, pairTv(CASA, true, undefined, true))
  const app = await asBruno(f, pairTv(CASA, true))
  const file = `households/${CASA}.md`
  f.docs.write(file, olderWriter(f.docs.read(file)))
  const is = async (token: string) => (await f.ok(isTvPage(token))).web
  expect(await is(page.deviceToken)).toBe(true)
  expect(await is(app.deviceToken)).toBe(false)
})
