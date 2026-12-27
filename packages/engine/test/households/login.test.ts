import { expect, test } from 'vite-plus/test'
import {
  recordFeedback,
  addHouseholdMember,
  createHousehold,
  removeHouseholdMember,
  editSessionAttendees,
  personView,
  pairTv,
  signInDevice,
  signOutDevice,
  setHouseholdLogin,
  signInHousehold,
  sharedProfiles,
  sharedShelves,
  tvProfiles,
  setProfilePin,
  unlockProfile,
  tvPosition,
  playbackCredential,
  restoreGroup,
  playbackPositions,
  tvShelves,
  tvSession,
  tvTonight,
  tvWatched,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import {
  AS_BRUNO,
  AS_VERA,
  CASA,
  casa,
  asBruno,
  signUp,
  member,
  refuses,
  viewingFixture,
} from './support.ts'

const credentials = ['sala-azul', 'uma senha comprida'] as const

async function browserGroup(f: Fixture, locked = false) {
  await asBruno(f, addHouseholdMember({ ...casa, person: 'vera' }))
  await asBruno(f, setHouseholdLogin(CASA, ...credentials))
  const access = await f.ok(signInHousehold(...credentials))
  const proofs = new Map<string, string>()
  const browser = { ...access, browser: 'first', proofs }
  const attendees = ['bruno', 'vera']
  if (locked) {
    for (const person of attendees) {
      const account = await signUp(f, person, person)
      await f.ok(setProfilePin(person, '0482'), {}, account)
      await refuses(f.run(tvSession(browser, attendees)))
      const { unlock } = await f.ok(unlockProfile(access, person, '0482'))
      proofs.set(person, unlock)
    }
  }
  const { session, films } = await f.ok(tvSession(browser, attendees))
  const film = films[0]!.id
  const viewers = attendees.map((person) => ({ person }))
  return { browser, attendees, session, film, viewers }
}

test.each(['edited', 'removed', 'closed', 'PIN reset'])(
  'Casa browser rejects the whole group after the session is %s',
  async (change) => {
    const f = useFixture()
    const { browser, attendees, session, film, viewers } = await browserGroup(
      f,
      change === 'PIN reset',
    )
    await f.ok(restoreGroup(browser, session, attendees))
    await f.ok(tvTonight(browser, session, film, attendees))
    if (change === 'edited') {
      await asBruno(f, editSessionAttendees(session, ['bruno', 'teo']))
      await refuses(f.run(restoreGroup(browser, session, attendees)))
      // Restoring the original viewers does not restore the saved version.
      await asBruno(f, editSessionAttendees(session, attendees))
    } else if (change === 'removed')
      await asBruno(f, removeHouseholdMember({ ...casa, person: 'vera' }))
    else if (change === 'PIN reset')
      await f.ok(setProfilePin('vera', '6421'), {}, AS_VERA)
    else await asBruno(f, recordFeedback({ session, film: null }))
    await refuses(f.run(restoreGroup(browser, session, attendees)))
    await refuses(f.run(playbackCredential(CASA, attendees, browser, session)))
    await refuses(f.run(tvTonight(browser, session, film, attendees)))
    await refuses(f.run(tvWatched(browser, film, viewers, undefined, session)))
    await refuses(
      f.run(tvPosition(browser, attendees, film, 456, [0, 0], session)),
    )
    for (const owner of attendees) {
      expect(await f.ok(playbackPositions(film), {}, { owner })).toEqual({})
      const { seen } = await f.ok(personView(owner))
      expect(seen.some((entry) => entry.source === 'Finder TV')).toBe(false)
    }
  },
)

test('Casa browser binds the full group to its own session and saves every position', async () => {
  const f = useFixture()
  const { browser, attendees, session, film, viewers } = await browserGroup(f)
  const other = { ...browser, browser: 'other' }
  await refuses(f.run(tvTonight(browser, session, film)))
  await refuses(f.run(tvWatched(other, film, viewers, undefined, session)))
  await refuses(f.run(tvPosition(other, attendees, film, 123, [0, 0], session)))
  await refuses(
    f.run(tvWatched(browser, film, viewers.slice(0, 1), undefined, session)),
  )
  await refuses(f.run(tvPosition(browser, attendees, film, 123, [0, 0], '')))
  await refuses(f.run(tvWatched(browser, film, viewers, undefined, '')))
  await f.ok(tvTonight(browser, session, film, attendees))
  const reversed = attendees.toReversed()
  const group = (ms?: number, rev?: number[], who?: string) =>
    tvPosition(browser, reversed, film, ms, rev, session, who)
  const resume = (who: string) => group(undefined, undefined, who)
  const saved = (position: number, revisions: number[]) => ({
    film,
    position,
    revisions,
  })
  await f.ok(tvPosition(browser, ['vera'], film, 123, [0], ''))
  expect(await f.ok(resume('bruno'))).toEqual(saved(0, [1, 0]))
  await refuses(f.run(resume('iara')))
  expect(await f.ok(group())).toEqual(saved(123, [1, 0]))
  await f.ok(tvPosition(browser, ['bruno'], film, 456, [0], ''))
  expect((await f.ok(resume('bruno'))).position).toBe(456)
  await refuses(f.run(group(0, [1, 0])))
  expect(await f.ok(group())).toEqual(saved(123, [1, 1]))
  const personal = await asBruno(f, playbackPositions(film))
  expect(personal[film]).toMatchObject({ household: CASA, position: 456 })
  await f.ok(group(0, [1, 1]))
  const day = '2026-11-19'
  const report = tvWatched(browser, film, viewers, day, session)
  await f.ok(report)
  const pause = { ...browser, checkpoint: 'pause' }
  const exit = { ...browser, previous: 'pause' }
  await f.ok(tvPosition(pause, reversed, film, 789, [2, 2], session))
  await refuses(f.run(tvPosition(exit, ['vera'], film, 900, [2], '')))
  const rated = [{ person: 'bruno', rating: 9 }, { person: 'vera' }]
  await f.ok(tvWatched(browser, film, rated, day, session))
  await f.ok(report)
  expect(await f.ok(group())).toEqual(saved(789, [3, 3]))
  for (const person of attendees) {
    const { seen } = await f.ok(personView(person))
    expect(seen.filter((entry) => entry.source === 'Finder TV')).toMatchObject([
      { film, watched: day, rating: person === 'bruno' ? 4.5 : null },
    ])
  }
  await f.ok(tvPosition(browser, ['bruno'], film, 0, [3], ''))
  // Vera still has the pause. Bruno advanced elsewhere, so neither may change.
  const close = (r: number) =>
    tvPosition(exit, reversed, film, 900, [2, r], session)
  await refuses(f.run(close(2)))
  await refuses(f.run(close(3)))
  expect(await f.ok(group())).toEqual(saved(789, [3, 4]))
  expect(await asBruno(f, playbackPositions(film))).toEqual({})
})

test('Casa login grants playback and shelves to current members until a Dono resets it', async () => {
  const { f, token, watched } = await viewingFixture(useFixture())
  const set = setHouseholdLogin(CASA, ...credentials)
  await refuses(f.run(set, {}, AS_VERA))
  await refuses(f.run(set, {}, { owner: 'iara' }))
  await asBruno(f, set)
  await refuses(f.run(signInHousehold('sala-azul', 'outra senha comprida')))
  const access = await f.ok(signInHousehold('Sala-Azul', credentials[1]))
  const roster = async () =>
    (await f.ok(sharedProfiles(access))).profiles.map((p) => p.person)
  expect(await roster()).toEqual(['bruno', 'iara', 'teo'])
  const { shelves } = await f.ok(sharedShelves(access, 'iara'))
  expect(shelves[0]?.films[0]).toHaveProperty('id')
  await refuses(f.run(sharedShelves(access, 'vera')))
  const browser = { ...access, browser: 'first' }
  const attendees = ['iara', 'teo']
  for (const ids of [['iara', 'vera'], ['bruno'], ['bruno', 'bruno']])
    await refuses(f.run(tvSession(browser, ids)))
  const { session, films } = await f.ok(tvSession(browser, attendees))
  // The TV's cards say who a title suits, and the site's do not (#3960).
  const onTv = (await f.ok(tvSession(token, attendees))).films
  expect(onTv.map((film) => ({ ...film, badge: undefined }))).toEqual(films)
  expect(films[0]).not.toHaveProperty('badge')
  expect(films[0]).not.toHaveProperty('evidence')
  const film = films[0]!.id
  const other = { ...access, browser: 'other' }
  await refuses(f.run(tvTonight(other, session, film, attendees)))
  await f.ok(tvTonight(browser, session, film, attendees))
  const play = playbackCredential(CASA, attendees, browser, session)
  const viewer = { person: 'iara', rating: 8 }
  const report = tvWatched(browser, film, [viewer], undefined, '')
  await f.ok(play)
  await f.ok(report)
  await asBruno(f, removeHouseholdMember(member))
  expect(await roster()).toEqual(['bruno', 'teo'])
  await refuses(f.run(tvSession(browser, attendees)))
  expect(await watched()).toMatchObject([{ film, rating: 4 }])
  await refuses(f.run(sharedShelves(access, 'iara')))
  await refuses(f.run(report))
  await refuses(f.run(play))
  await asBruno(f, addHouseholdMember(member))
  expect(await roster()).toContain('iara')
  expect(await watched()).toMatchObject([{ film, rating: 4 }])
  await signUp(f, 'bruno', 'Bruno')
  await f.ok(setProfilePin('iara', '0482'), {}, AS_BRUNO)
  await refuses(f.run(tvSession(browser, attendees)))
  const { unlock } = await f.ok(unlockProfile(access, 'iara', '0482'))
  const unlocked = { ...browser, proofs: new Map([['iara', unlock]]) }
  await f.ok(tvSession(unlocked, attendees))
  await refuses(f.run(sharedShelves(access, 'iara')))
  await f.ok(sharedShelves(access, 'iara', unlock))
  const replacement = ['sala-verde', 'nova senha comprida'] as const
  await f.ok(setHouseholdLogin(CASA, ...replacement), {}, AS_BRUNO)
  await refuses(f.run(tvSession(unlocked, attendees)))
  await refuses(f.run(sharedProfiles(access)))
  await refuses(f.run(report))
  await refuses(f.run(sharedShelves(access, 'bruno')))
  await refuses(f.run(signInHousehold(...credentials)))
  await f.ok(signInHousehold(...replacement))
})

test('a Casa password needs 4 characters after trimming, up to 128', async () => {
  const f = useFixture()
  const set = (password: string) => setHouseholdLogin(CASA, 'sala', password)
  for (const short of ['abc', ' abc ', 'x'.repeat(129)])
    await refuses(f.run(set(short), {}, AS_BRUNO))
  await f.ok(set('ab12'), {}, AS_BRUNO)
  await refuses(f.run(signInHousehold('sala', 'ab13')))
  const access = await f.ok(signInHousehold('sala', 'ab12'))
  expect(access.household).toBe(CASA)
})

test('two Casas cannot claim the same identifier or use each other’s login', async () => {
  const f = useFixture()
  const password = 'uma senha da fixture'
  const otherPassword = 'outra senha da fixture'
  const create = createHousehold({ name: 'Sala da Vera' })
  const { household } = await f.ok(create, {}, AS_VERA)
  const login = (id: string) => setHouseholdLogin(household, id, otherPassword)
  await f.ok(setHouseholdLogin(CASA, 'casa-azul', password), {}, AS_BRUNO)
  await refuses(f.run(login('CASA-AZUL'), {}, AS_VERA))
  await f.ok(login('casa-verde'), {}, AS_VERA)
  await refuses(f.run(signInHousehold('casa-verde', password)))
  const access = await f.ok(signInHousehold('casa-verde', otherPassword))
  const { profiles } = await f.ok(sharedProfiles(access))
  expect(profiles.map((p) => p.person)).toEqual(['vera'])
  await refuses(f.run(sharedProfiles({ ...access, household: CASA })))
  await refuses(f.run(sharedShelves(access, 'bruno')))
})

test('Casa installations are individually revocable and expire on reset without unpairing QR devices', async () => {
  const f = useFixture()
  const reset = setHouseholdLogin(CASA, ...credentials)
  await f.ok(reset, {}, AS_BRUNO)
  await refuses(f.run(signInDevice('sala-azul', 'outra senha comprida')))
  const first = await f.ok(signInDevice(...credentials))
  const second = await f.ok(signInDevice(...credentials))
  const qr = await f.ok(pairTv(CASA, true), {}, AS_BRUNO)
  expect((await f.ok(tvProfiles(first.deviceToken))).target).toBe(false)
  await f.ok(signOutDevice(first.deviceToken))
  await refuses(f.run(signOutDevice(first.deviceToken)))
  await refuses(f.run(tvProfiles(first.deviceToken)))
  expect((await f.ok(tvProfiles(second.deviceToken))).id).toBe(second.id)
  await f.ok(reset, {}, AS_BRUNO)
  await refuses(f.run(tvProfiles(second.deviceToken)))
  expect((await f.ok(tvProfiles(qr.deviceToken))).target).toBe(true)
})

test('profile PIN requires a personal account with access and binds an unlock to one device and revision', async () => {
  const { f, token: deviceToken } = await viewingFixture(useFixture())
  const pin = '0482'
  const set = (value: string | null) => setProfilePin('iara', value)
  await refuses(f.run(set(pin)))
  await signUp(f, 'bruno', 'Bruno')
  const outsider = await signUp(f, 'luz', 'Luz')
  await refuses(f.run(set('12'), {}, AS_BRUNO))
  await refuses(f.run(set(pin), {}, outsider))
  await f.ok(set(pin), {}, AS_BRUNO)
  const { profiles } = await f.ok(tvProfiles(deviceToken))
  // The recovery key is made of random ids, which can hold any four digits
  // by chance (#3298): it is checked by its shape, and the rest by the PIN.
  expect(profiles[1]).toMatchObject({
    locked: true,
    recovery: expect.stringMatching(/^local\.[a-f0-9]{16}\.[\w-]{43}$/),
  })
  const shown = profiles.map((profile) => ({ ...profile, recovery: null }))
  expect(JSON.stringify(shown)).not.toContain(pin)
  await refuses(f.run(tvShelves(deviceToken, 'iara')))
  await f.ok(tvShelves(deviceToken, 'teo'))
  await refuses(f.run(unlockProfile(deviceToken, 'iara', '1234')))
  const { unlock } = await f.ok(unlockProfile(deviceToken, 'iara', pin))
  const authorized = deviceToken + '.' + unlock
  await f.ok(tvShelves(authorized, 'iara'))
  // Unlocked, she still says she has a PIN: a change to her asks it (#3674).
  const [bruno, iara] = (await f.ok(tvProfiles(authorized))).profiles
  expect(iara).toMatchObject({ pin: true })
  expect(iara).not.toHaveProperty('locked')
  expect(bruno).not.toHaveProperty('pin')
  const other = await f.ok(pairTv(CASA), {}, AS_BRUNO)
  await refuses(f.run(tvShelves(other.deviceToken + '.' + unlock, 'iara')))
  await f.ok(set('5683'), {}, AS_BRUNO)
  await refuses(f.run(tvShelves(authorized, 'iara')))
  await f.ok(set(null), {}, AS_BRUNO)
  await f.ok(tvShelves(deviceToken, 'iara'))
})
