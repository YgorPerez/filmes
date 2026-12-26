import { expect, test } from 'vite-plus/test'
import { makeEngine, unlockProfile } from '../../src/index.ts'
import { useFixture } from '../fixture.ts'
import { guarded, pass, PIN, WRONG } from './pin-limit-support.ts'

// The count of wrong PINs on a profile and the wait it brings. Whose tries count is in `pin-limit-whose.test.ts`.

/** What each wrong PIN after the fourth makes the profile wait. */
const WAITS = [1, 5, 15, 60, 360, 360].map((minutes) => minutes * 60)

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
