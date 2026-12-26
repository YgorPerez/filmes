import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  makeEngine,
  pairTv,
  removeHouseholdMember,
  setHouseholdLogin,
  setProfilePin,
  sharedProfiles,
  signInHousehold,
  signOutDevice,
  tvProfiles,
  unlockProfile,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { AS_BRUNO, CASA, member, signUp } from './support.ts'

const PIN = '0482'
const WRONG = '1111'
/** What each wrong PIN after the fourth makes the profile wait. */
const WAITS = [1, 5, 15, 60, 360, 360].map((minutes) => minutes * 60)

type As = Parameters<Fixture['run']>[2]

/** Iara has a PIN, on a Casa with two devices and a browser. */
async function guarded(f: Fixture) {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 10, 20, 12) })
  onTestFinished(() => void vi.useRealTimers())
  await signUp(f, 'bruno', 'Bruno')
  await f.ok(setProfilePin('iara', PIN), {}, AS_BRUNO)
  await f.ok(setHouseholdLogin(CASA, 'sala-azul', 'uma senha'), {}, AS_BRUNO)
  const [tv, phone] = [
    await f.ok(pairTv(CASA), {}, AS_BRUNO),
    await f.ok(pairTv(CASA), {}, AS_BRUNO),
  ]
  const browser = await f.ok(signInHousehold('sala-azul', 'uma senha'))
  type From = Parameters<typeof unlockProfile>[0]
  const attempt = async (
    pin: string,
    from: From = tv.deviceToken,
    { person = 'iara', as }: { person?: string; as?: As } = {},
  ) => {
    const done = await f.run(unlockProfile(from, person, pin), {}, as)
    if (done.exitCode === 0) return 'open'
    const { code, retryAfter = 0 } = done.output.error
    return code === 'rate_limited'
      ? `wait ${retryAfter}`
      : `wrong ${retryAfter}`
  }
  return { f, attempt, tv: tv.deviceToken, phone: phone.deviceToken, browser }
}

const pass = (seconds: number) => vi.setSystemTime(Date.now() + seconds * 1000)

test('wrong PINs from every device and browser add up on the profile, whose wait refuses the right one too', async () => {
  const { attempt, tv, phone, browser } = await guarded(useFixture())
  for (const from of [tv, phone, browser, phone])
    expect(await attempt(WRONG, from)).toBe('wrong 0')
  expect(await attempt(WRONG, browser)).toBe('wrong 60')
  for (const from of [tv, phone, browser])
    expect(await attempt(PIN, from)).toBe('wait 60')
  pass(59)
  expect(await attempt(PIN, tv)).toBe('wait 1')
  pass(1)
  expect(await attempt(PIN, tv)).toBe('open')
})

test('the wait grows with each wrong PIN, up to six hours, and trying meanwhile does not stretch it', async () => {
  const { attempt } = await guarded(useFixture())
  for (let i = 0; i < 4; i++) await attempt(WRONG)
  for (const wait of WAITS) {
    expect(await attempt(WRONG)).toBe(`wrong ${wait}`)
    pass(wait / 2)
    expect(await attempt(WRONG)).toBe(`wait ${wait / 2}`)
    pass(wait / 2)
  }
  expect(await attempt(PIN)).toBe('open')
})

test('the right PIN clears the count', async () => {
  const { attempt } = await guarded(useFixture())
  for (let round = 0; round < 2; round++) {
    for (let i = 0; i < 4; i++) expect(await attempt(WRONG)).toBe('wrong 0')
    expect(await attempt(PIN)).toBe('open')
  }
})

test('PINs sent at once never get more tries than one after another', async () => {
  const { attempt, tv, phone, browser } = await guarded(useFixture())
  const burst = async (pins: string[]) => {
    const answers = await Promise.all(
      pins.map((pin, i) => attempt(pin, [tv, phone, browser][i % 3])),
    )
    return answers.filter((answer) => !answer.startsWith('wait')).length
  }
  const pins = Array.from({ length: 24 }, (_, i) => String(1000 + i))
  expect(await burst(pins)).toBe(5)
  pass(60)
  expect(await burst(pins)).toBe(1)
  expect(await attempt(PIN)).toBe('wait 300')
})

test('a restart keeps the count and the wait', async () => {
  const { f, attempt, tv } = await guarded(useFixture())
  for (let i = 0; i < 5; i++) await attempt(WRONG)
  const restarted = makeEngine(f.vars)
  try {
    const run = (pin: string) => restarted.run(unlockProfile(tv, 'iara', pin))
    expect(await run(PIN)).toMatchObject({
      output: { error: { code: 'rate_limited', retryAfter: 60 } },
    })
    pass(60)
    expect(await run(WRONG)).toMatchObject({
      output: { error: { code: 'invalid_usage', retryAfter: 300 } },
    })
  } finally {
    await restarted.dispose()
  }
})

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
