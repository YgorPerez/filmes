import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import type { DebridClient } from './debrid-client'
import {
  follow,
  forgetPreparations,
  LIMITS,
  measured,
  type Reading,
} from './preparation'

const account = (name: string) => ({ account: name }) as DebridClient
const LOOK_MS = 10_000
const HOUR = 60 * 60_000

beforeEach(() => {
  forgetPreparations()
  vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 10, 20, 12) })
  onTestFinished(() => {
    vi.useRealTimers()
  })
})

/** Looks every 10 s for as long as `ms`, at what `read` answers; what came of the
 * wait and when, or that it goes on. */
function watch(read: (look: number) => Reading | undefined, ms = HOUR) {
  forgetPreparations()
  for (let look = 0; look * LOOK_MS <= ms; look++) {
    const verdict = follow(account('one'), 'AB', read(look))
    if (verdict !== 'waiting' && verdict !== 'unsure')
      return { verdict, after: look * LOOK_MS }
    vi.setSystemTime(Date.now() + LOOK_MS)
  }
  return 'waiting'
}
const going = (progress?: number, speed?: number): Reading => ({
  state: 'going',
  progress,
  speed,
})
const stopped = (after: number) => ({ verdict: 'stopped', after })

test('a download that moves is waited for however long it takes', () => {
  expect(watch((n) => going(n / 2000, 0), 5 * HOUR)).toBe('waiting')
  // Its steps are long, and bytes come in.
  expect(watch(() => going(0.4, 1_000_000), 5 * HOUR)).toBe('waiting')
})

test('one that goes back, as when it is checked again, still moves', () => {
  expect(watch((n) => going(n % 12 ? 0.5 : 0.4, 0))).toBe('waiting')
})

test('the same progress with nothing coming in is a stop, also at 0 % and at 100 % with no file', () => {
  for (const progress of [0, 0.6, 1])
    expect(watch(() => going(progress, 0))).toEqual(stopped(LIMITS.stoppedMs))
})

test('0 % that then moves is waited for', () => {
  expect(watch((n) => going(n < 15 ? 0 : n / 2000, 0))).toBe('waiting')
})

test('one that the service calls stalled is a stop, with no number at all', () => {
  expect(watch(() => ({ state: 'stalled' }))).toEqual(stopped(LIMITS.stoppedMs))
})

test('the queue has a longer time, which ends as it starts to download', () => {
  expect(watch(() => ({ state: 'queued' }))).toEqual(stopped(LIMITS.queuedMs))
  expect(
    watch((n) => (n < 59 ? { state: 'queued' } : going(n / 2000, 0))),
  ).toBe('waiting')
})

test('at a stage with no numbers it is never stopped: after a while she is asked', () => {
  expect(watch(() => ({ state: 'working', progress: 1, speed: 0 }))).toEqual({
    verdict: 'unknown',
    after: LIMITS.stageMs,
  })
})

test.each([
  ['no progress', going()],
  ['no speed', going(0.4)],
  ['a speed of 0 alone', going(undefined, 0)],
  ['no answer', undefined],
])('%s is no stop: after a while she is asked', (_, reading) => {
  expect(watch(() => reading)).toEqual({
    verdict: 'unknown',
    after: LIMITS.unknownMs,
  })
  // She asks for it again.
  expect(follow(account('one'), 'ab', reading)).toBe('unsure')
})

test('a look that fails between two good ones changes nothing', () => {
  const failing = (n: number) => n % 5 === 2
  expect(watch((n) => (failing(n) ? undefined : going(n / 2000, 0)))).toBe(
    'waiting',
  )
  expect(watch((n) => (failing(n) ? undefined : going(0.4, 0)))).toEqual(
    stopped(LIMITS.stoppedMs),
  )
  // Nor is the end of the time a failure's to tell.
  const last = LIMITS.stoppedMs / LOOK_MS
  expect(watch((n) => (n === last ? undefined : going(0.4, 0)))).toEqual(
    stopped(LIMITS.stoppedMs + LOOK_MS),
  )
})

test('a stop holds for who asks next with the same key, until the download moves', () => {
  watch(() => going(0.4, 0))
  expect(follow(account('one'), 'ab', going(0.4, 0))).toBe('stopped')
  expect(follow(account('two'), 'ab', going(0.4, 0))).toBe('waiting')
  expect(follow(account('one'), 'ab', going(0.5, 0))).toBe('waiting')
  expect(follow(account('one'), 'ab', going(0.5, 0))).toBe('waiting')
})

test('two equal looks far apart are no stop: nobody looked between them', () => {
  expect(follow(account('one'), 'ab', going(0.4, 0))).toBe('waiting')
  vi.setSystemTime(Date.now() + HOUR)
  expect(follow(account('one'), 'ab', going(0.4, 0))).toBe('waiting')
})

test('an odd number is none', () => {
  for (const odd of [null, undefined, '40', NaN, -1, 101, {}])
    expect(measured(odd, 100)).toBeUndefined()
  expect(measured(0, 100)).toBe(0)
})
