import { expect, test } from 'vite-plus/test'
import {
  removeHouseholdMember,
  setProfilePin,
  sharedProfiles,
  signInHousehold,
  signOutDevice,
  tvProfiles,
} from '../../src/index.ts'
import { useFixture } from '../fixture.ts'
import { guarded, pass, PIN, WRONG, type As } from './pin-limit-support.ts'
import { AS_BRUNO, member, signUp } from './support.ts'

// Whose tries count on a profile's PIN, whose own do not, and what ends the wait of `pin-limit.test.ts`.

test('who locks a profile out does not lock her own sign-in, which has a limit of its own', async () => {
  const { f, attempt } = await guarded(useFixture())
  await f.ok(setProfilePin('bruno', '0123'), {}, AS_BRUNO)
  const others = (pin: string, as?: As) =>
    attempt(pin, undefined, { person: 'bruno', as })
  const own = (pin: string) => others(pin, AS_BRUNO)
  const vera = await signUp(f, 'vera', 'Vera')
  for (let i = 0; i < 5; i++) await others(WRONG, i % 2 ? vera : undefined)
  // Another Conta is one more of the others.
  expect(await others('0123', vera)).toBe('wait 60')
  expect(await own('0123')).toBe('open')
  // The right PIN opened it for everyone.
  expect(await others('0123')).toBe('open')

  for (let i = 0; i < 4; i++) expect(await own(WRONG)).toBe('wrong 0')
  expect(await own(WRONG)).toBe('wrong 60')
  expect(await own('0123')).toBe('wait 60')
  // Hers count together with everyone's.
  expect(await others('0123')).toBe('wait 60')
  // Changing the PIN with her Conta never waits, and ends every wait.
  await f.ok(setProfilePin('bruno', '7788'), {}, AS_BRUNO)
  expect(await own('7788')).toBe('open')
  expect(await others('7788')).toBe('open')
})

test('a new PIN ends the wait of a profile someone keeps', async () => {
  const { f, attempt } = await guarded(useFixture())
  for (let i = 0; i < 5; i++) await attempt(WRONG)
  await f.ok(setProfilePin('iara', PIN), {}, AS_BRUNO)
  for (let i = 0; i < 4; i++) expect(await attempt(WRONG)).toBe('wrong 0')
  expect(await attempt(PIN)).toBe('open')
})

test('what was no try at her PIN is not counted', async () => {
  const { f, attempt, tv, phone } = await guarded(useFixture())
  await f.ok(setProfilePin('teo', '5566'), {}, AS_BRUNO)
  await f.ok(signOutDevice(phone))
  for (let i = 0; i < 6; i++) {
    expect(await attempt('12')).toBe('wrong 0')
    expect(await attempt(WRONG, phone)).not.toContain('wait')
    expect(await attempt(WRONG, tv, { person: 'vera' })).toBe('wrong 0')
    await attempt(WRONG, tv, { person: 'teo' })
  }
  expect(await attempt(PIN)).toBe('open')
  expect(await attempt('5566', tv, { person: 'teo' })).toBe('wait 60')
})

test('the key of a device out of the Casa shares the limit of the profile', async () => {
  const { f, attempt, tv } = await guarded(useFixture())
  const { profiles } = await f.ok(tvProfiles(tv))
  const { recovery } = profiles.find((p) => p.person === 'iara')!
  if (typeof recovery !== 'string') throw new Error('no recovery key')
  await f.ok(signOutDevice(tv))
  const browser = await f.ok(signInHousehold('sala-azul', 'uma senha'))
  for (let i = 0; i < 4; i++) await attempt(WRONG, recovery)
  expect(await attempt(WRONG, browser)).toBe('wrong 60')
  expect(await attempt(PIN, recovery)).toBe('wait 60')
  // A forged key is refused before anything is counted.
  pass(60)
  for (let i = 0; i < 3; i++)
    expect(await attempt(WRONG, recovery.slice(0, -4) + 'AAAA')).toBe('wrong 0')
  expect(await attempt(PIN, recovery)).toBe('open')
})

test('a browser put out of the Casa tries no PIN of who left', async () => {
  const { f, attempt, browser } = await guarded(useFixture())
  await f.ok(removeHouseholdMember(member), {}, AS_BRUNO)
  for (let i = 0; i < 6; i++)
    expect(await attempt(WRONG, browser)).toBe('wrong 0')
  const { profiles } = await f.ok(sharedProfiles(browser))
  expect(profiles.map((p) => p.person)).not.toContain('iara')
})
