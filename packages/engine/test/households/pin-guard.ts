// A profile with a PIN, and who may try it (#3675).

import { onTestFinished, vi } from 'vite-plus/test'
import {
  pairTv,
  setHouseholdLogin,
  setProfilePin,
  signInHousehold,
  unlockProfile,
} from '../../src/index.ts'
import type { Fixture } from '../fixture.ts'
import { AS_BRUNO, CASA, signUp } from './support.ts'

export const PIN = '0482'
export const WRONG = '1111'

export type As = Parameters<Fixture['run']>[2]

/** Iara has a PIN, on a Casa with two devices and a browser. */
export async function guarded(f: Fixture) {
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

export const pass = (seconds: number) =>
  vi.setSystemTime(Date.now() + seconds * 1000)
