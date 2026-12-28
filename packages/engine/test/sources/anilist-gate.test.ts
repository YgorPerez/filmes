// AniList's limit (#4198): 30 requests a minute for the whole process, and the wait it asks for.
import { Effect } from 'effect'
import { afterEach, expect, test, vi } from 'vite-plus/test'
import { AniListGate, type ServiceChange } from '../../src/index.ts'
import { useAnime } from '../anime-shows.ts'
import { aniListScene } from '../imports/anilist-scene.ts'
import { person } from '../imports/two-services.ts'
import { aniError } from './anilist-site.ts'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const FIRST_ID = 300_000
const ids = (size: number) =>
  Array.from({ length: size }, (_, n) => FIRST_ID + n)

const clock = () => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
  vi.setSystemTime(new Date('2026-11-20T10:00:00Z'))
}

/** Runs it with the time going on, and counts the turns the rest of the
 * server had. */
const during = async <A>(work: Promise<A>) => {
  let isOver = false
  const over = () => {
    isOver = true
  }
  work.then(over, over)
  let turns = 0
  while (!isOver) {
    await vi.advanceTimersByTimeAsync(100)
    await new Promise((resolve) => setImmediate(resolve))
    turns += 1
  }
  return { value: await work, turns }
}

const mostInMinute = (times: readonly number[]) =>
  Math.max(
    ...times.map(
      (from) => times.filter((at) => at >= from && at < from + 60_000).length,
    ),
  )

const progress = (id: number): ServiceChange => ({
  change: 'watched',
  title: { kind: 'show', ids: { anilist: String(id) }, anime: true, number: 1 },
  at: null,
})

test('a large list is read and written under the limit, with the wait it asks for', async () => {
  const { site, live, logins, run } = await aniListScene(useAnime(), {
    gate: new AniListGate(),
  })
  clock()
  // A write goes by what its own run has read.
  const lease = (await logins.connection.startSync!(person, 60_000))!
  const all = ids(1300)
  for (const id of all) site.put(id, { status: 'PLANNING' })
  site.limit = 30
  const { value: read } = await during(run(live.read!(person, null, lease)))
  expect(read).toMatchObject({ whole: true })
  // Three parts, twice, after who she is.
  expect(site.asked).toHaveLength(7)

  // The fifth request meets a limit that somebody else spent.
  const refusedAt = site.times.length + 4
  site.answers.push(
    ...Array.from({ length: 4 }, () => () => null),
    aniError(429, 'Too Many Requests.', {}, { 'Retry-After': '45' }),
  )
  const { value, turns } = await during(
    run(live.write(person, all.slice(0, 700).map(progress), lease)),
  )
  expect(value).toEqual({ leftOut: [] })
  expect(site.sent).toHaveLength(700)
  expect(all.filter((id) => site.of(id)?.progress === 1)).toHaveLength(700)
  expect(mostInMinute(site.times)).toBeLessThan(30)
  expect(site.times[refusedAt + 1]! - site.times[refusedAt]!).toBeGreaterThan(
    44_999,
  )
  expect(turns).toBeGreaterThan(500)
}, 60_000)

test('two Pessoas and the public scores share one limit', async () => {
  clock()
  const gate = new AniListGate()
  const times: number[] = []
  const one = Effect.andThen(
    gate.turn,
    Effect.sync(() => times.push(Date.now())),
  )
  await during(
    Promise.all(Array.from({ length: 70 }, () => Effect.runPromise(one))),
  )
  expect(times).toHaveLength(70)
  expect(mostInMinute(times)).toBeLessThan(30)
})

test('a long wait ends the request at once, and says until when', async () => {
  clock()
  const gate = new AniListGate()
  gate.close(Date.now(), 3600, 'HTTP 403')
  const failure = await Effect.runPromise(Effect.flip(gate.turn))
  expect(failure).toMatchObject({ reason: 'HTTP 403', retryAfter: 3600 })
  vi.setSystemTime(Date.now() + 3_600_000)
  await Effect.runPromise(gate.turn)
})

test('a list of thousands nobody knows waits whole, and sends nothing', async () => {
  const { site, sync, summary } = await aniListScene(useAnime())
  for (const id of ids(2600)) site.put(id, { progress: 2, score: 70 })
  await sync(2)
  expect((await summary()).waiting).toHaveLength(2600)
  // Six parts twice; then once, for nothing changed.
  expect(site.asked.filter((what) => what !== 'Viewer')).toHaveLength(18)
  expect(site.sent).toEqual([])
}, 60_000)
