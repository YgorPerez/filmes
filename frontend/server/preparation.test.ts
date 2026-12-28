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
/** After what moved: the next look is the first that does not. */
const STOPS_MS = LOOK_MS + LIMITS.stoppedMs
const stopped = (after: number) => ({ verdict: 'stopped', after })

test('a download that moves is waited for however long it takes', () => {
  expect(watch((n) => going(n / 2000, 0), 5 * HOUR)).toBe('waiting')
  // Its steps are long, each just before the limit, and bytes come in.
  const steps = LIMITS.stageMs / LOOK_MS - 1
  const slow = (n: number) => going(Math.floor(n / steps) / 100, 1_000_000)
  expect(watch(slow, 5 * HOUR)).toBe('waiting')
})

test('bytes that come in and bring no new percentage are no stop, and have an end: she is asked', () => {
  const end = { verdict: 'unknown', after: LIMITS.stageMs }
  expect(watch(() => going(0.4, 1_000_000))).toEqual(end)
  expect(watch(() => going(undefined, 1_000_000))).toEqual(end)
  expect(watch((n) => going(n % 2 ? 0.39 : 0.4, 1_000_000))).toEqual(end)
})

test('an advance at 9 minutes gives those bytes all of the 10 again, however often', () => {
  const nine = (9 * 60_000) / LOOK_MS
  const steps = (n: number) => going(Math.floor(n / nine) / 100, 1_000_000)
  expect(watch(steps, 10 * HOUR)).toBe('waiting')
  const once = (n: number) => going(n < nine ? 0.4 : 0.41, 1_000_000)
  expect(watch(once)).toEqual({
    verdict: 'unknown',
    after: 9 * 60_000 + LOOK_MS + LIMITS.stageMs,
  })
})

test('one that goes back and comes again to where it was has not moved, and past it it has', () => {
  expect(watch((n) => going(n % 12 ? 0.5 : 0.4, 0))).toEqual(
    stopped(10_000 + STOPS_MS),
  )
  const back = (n: number) => going(n % 2 ? 0.39 : 0.4, 0)
  expect(watch(back)).toEqual(stopped(LIMITS.stoppedMs))
  // 41 % just before the end.
  expect(watch((n) => (n < 17 ? back(n) : going(0.41, 0)))).toEqual(
    stopped(170_000 + STOPS_MS),
  )
})

test('one that begins again from nothing has its times again, once', () => {
  expect(
    watch((n) => (n < 17 ? going(0.6, 0) : going((n - 17) / 2000, 0))),
  ).toBe('waiting')
  // There and back is no second one.
  expect(watch((n) => going(n % 12 < 6 ? 0.6 : 0, 0))).toEqual(
    stopped(2 * 60_000 + STOPS_MS),
  )
})

test('her press begins from where the download is now, also below where it was', () => {
  const look = (progress: number, again = false) => {
    vi.setSystemTime(Date.now() + LOOK_MS)
    const waiter = { play: 'hers', asks: true, again }
    return follow(account('one'), 'ab', going(progress, 0), waiter)
  }
  look(0.6)
  look(0.2, true)
  for (let n = 1; n < 40; n++) expect(look(0.2 + n / 100)).toBe('waiting')
  // Another torrent has nothing of this one.
  expect(follow(account('one'), 'cd', going(0.1, 0))).toBe('waiting')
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
    after: LIMITS.withoutNewsMs,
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

// A play whose network comes and goes: each look has its own distance to the one
// before, and only what comes in starts the times again (#4669).
const MIN = 60_000
const APART = 70_000
const queued: Reading = { state: 'queued' }
const unpacking: Reading = { state: 'working' }
type Look = [apart: number, reading: Reading | undefined]

/** The looks of one play, which ends its times by asking her: what came of the
 * wait and when, or that it goes on. */
function spaced(look: (n: number) => Look, play = 'play', most = 400) {
  const began = Date.now()
  for (let n = 0; n < most; n++) {
    const [apart, reading] = look(n)
    if (n) vi.setSystemTime(Date.now() + apart)
    const verdict = follow(account('one'), 'ab', reading, { play, asks: true })
    if (verdict !== 'waiting' && verdict !== 'unsure')
      return { verdict, after: Date.now() - began }
  }
  return 'waiting'
}
const asked = (after: number) => ({ verdict: 'unknown', after })

test.each<[string, Reading | undefined]>([
  ['the same progress', going(0.4, 0)],
  ['the same progress and no speed', going(0.4)],
  ['a place in the queue', queued],
  ['a stage with no numbers', unpacking],
  ['nothing', undefined],
])('looks over a minute apart that say %s have her asked', (_, reading) => {
  expect(spaced(() => [APART, reading])).toEqual(asked(2 * APART))
})

test('the same looks with progress are waited for however long it takes', () => {
  expect(spaced((n) => [APART, going(n / 2000, 0)])).toBe('waiting')
  // It moved while nobody could look.
  expect(spaced((n) => [n % 3 ? 10_000 : 100_000, going(n / 2000)])).toBe(
    'waiting',
  )
})

test('progress after a silence starts every time again', () => {
  const at = [0, 0, 0.1, 0.1, 0.2, 0.2]
  expect(spaced((n) => [APART, going(at[n] ?? 0.2, 0)])).toEqual(
    // The last of it came with the fifth look.
    asked(4 * APART + 2 * APART),
  )
})

test('every other look with no word changes neither a stop nor a queue', () => {
  const every = (reading: Reading) => (n: number) =>
    [10_000, n % 2 ? undefined : reading] as Look
  expect(spaced(every(going(0.4, 0)))).toEqual(stopped(LIMITS.stoppedMs))
  forgetPreparations()
  expect(spaced(every(queued))).toEqual(stopped(LIMITS.queuedMs))
})

test('a silence is no part of a stop or a queue, and does not start them again', () => {
  // A minute and a half of it on each side, and none for as long as may be.
  const around = (reading: Reading, before: number) => (n: number) =>
    [n === before ? 110_000 : 10_000, reading] as Look
  expect(spaced(around(going(0.4, 0), 9))).toEqual(
    stopped(LIMITS.stoppedMs + 110_000),
  )
  forgetPreparations()
  expect(spaced(around(queued, 30))).toEqual(stopped(LIMITS.queuedMs + 110_000))
})

test('a service that goes from one state to another and back has her asked, and is no stop', () => {
  const [still] = [going(0.4, 0)]
  const turns = [queued, still, unpacking]
  const end = spaced((n) => [10_000, turns[n % 3]])
  // Three minutes of a stop in all, a third of the time.
  expect(end).toMatchObject({ verdict: 'unknown' })
  expect((end as { after: number }).after).toBeGreaterThan(LIMITS.stoppedMs)
  expect((end as { after: number }).after).toBeLessThanOrEqual(9 * MIN + 30_000)
})

test('the queue and then a stop have each their own time', () => {
  expect(spaced((n) => [10_000, n < 59 ? queued : going(0, 0)])).toEqual(
    stopped(59 * 10_000 + LIMITS.stoppedMs),
  )
})

test('once she is asked it stays so until she says that it goes on', () => {
  spaced(() => [APART, queued])
  const look = (again?: boolean) => {
    vi.setSystemTime(Date.now() + 10_000)
    const waiter = { play: 'play', asks: true, again }
    return follow(account('one'), 'ab', queued, waiter)
  }
  // The answer may have been lost on its way.
  expect(look()).toBe('unknown')
  expect(look(true)).toBe('waiting')
  expect(spaced(() => [APART, queued])).toEqual(asked(2 * APART))
})

test('one play tells nothing of the times of another, also on the same download', () => {
  const look = (play: string, reading: Reading | undefined, again = false) =>
    follow(account('one'), 'ab', reading, { play, asks: true, again })
  look('hers', going(0.4))
  vi.setSystemTime(Date.now() + 110_000)
  expect(look('his', going(0.4))).toBe('unsure')
  // Another that begins does not start hers again.
  look('his', going(0.4), true)
  vi.setSystemTime(Date.now() + 10_000)
  expect(look('hers', going(0.4))).toBe('unknown')
  expect(look('his', going(0.4))).toBe('unsure')
  // What moves does so for both, whoever looks first.
  expect(look('his', going(0.5))).toBe('waiting')
  expect(look('hers', going(0.5))).toBe('waiting')
})

test('what another play saw first still moved for the one whose look told nothing', () => {
  const look = (play: string, reading: Reading | undefined) =>
    follow(account('one'), 'ab', reading, { play, asks: true })
  look('hers', going(0, 0))
  for (let n = 1; n < 200; n++) {
    vi.setSystemTime(Date.now() + 10_000)
    const now = going(Math.floor(n / 6) / 100, 0)
    // Once a minute it comes on, as his look says and hers does not.
    const steps = n % 6 === 0
    if (steps) look('his', now)
    expect(look('hers', steps ? undefined : now)).not.toBe('stopped')
  }
})

test('only the last plays to look at a download are remembered', () => {
  const look = (play: string) =>
    follow(account('one'), 'ab', undefined, { play, asks: true })
  look('first')
  for (let n = 0; n < 32; n++) look(`play ${n}`)
  vi.setSystemTime(Date.now() + HOUR)
  expect(look('play 31')).toBe('unknown')
  expect(look('first')).toBe('unsure')
})
