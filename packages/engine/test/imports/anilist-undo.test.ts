// The Notas on AniList's five scales, and the undo of what the Finder wrote there (#4198), over `AniListSite`.
import { afterEach, expect, test, vi } from 'vite-plus/test'
import { personRate, personSeen, watchlistAdd } from '../../src/index.ts'
import { useAnime } from '../anime-shows.ts'
import { aniDay, aniError, type AniEntry } from '../sources/anilist-site.ts'
import {
  FIRST,
  SECOND,
  SPIRITED,
  SPIRITED_THERE,
  THIRD,
  titan,
  aniListScene,
} from './anilist-scene.ts'
import { person } from './two-services.ts'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const FORMATS = [
  'POINT_100',
  'POINT_10_DECIMAL',
  'POINT_10',
  'POINT_5',
  'POINT_3',
] as const

// Notas

test.each(
  FORMATS.flatMap((format) =>
    [false, true].map((snaps) => [format, snaps] as const),
  ),
)(
  'no Nota drifts on %s (kept at its steps there: %s)',
  async (format, snaps) => {
    const { site, sync, rate, nota, sent, run, today } =
      await aniListScene(useAnime())
    site.scoreFormat = format
    site.snaps = snaps
    await run(personSeen({ person, film: SPIRITED, watched: '2026-10-02' }))
    for (const rating of [1, 4, 7, 8, 10]) {
      today(`2026-11-${20 + rating}`)
      await rate(SPIRITED, rating)
      await sync(2)
      const there = site.of(SPIRITED_THERE)?.score
      sent()
      await sync(2)
      expect(await nota(SPIRITED)).toBe(rating)
      expect(sent()).toEqual([])
      expect(site.of(SPIRITED_THERE)?.score).toBe(there)
    }
  },
)

test('a finer score of hers stays, and comes back after the Finder changed it', async () => {
  const { site, sync, rate, nota, sent, undo } = await aniListScene(useAnime())
  site.scoreFormat = 'POINT_100'
  site.put(SPIRITED_THERE, { status: 'COMPLETED', progress: 1, score: 87 })
  await sync(2)
  expect(await nota(SPIRITED)).toBe(9)
  await rate(SPIRITED, 9)
  await sync(2)
  expect(sent()).toEqual([])
  await rate(SPIRITED, 6)
  await sync(2)
  expect(site.of(SPIRITED_THERE)?.score).toBe(60)
  await undo()
  await sync()
  expect(site.of(SPIRITED_THERE)?.score).toBe(87)
})

test('a new scale there is no new Nota, here or there', async () => {
  const { site, sync, rate, nota, sent, run } = await aniListScene(useAnime())
  await run(personSeen({ person, film: SPIRITED, watched: '2026-10-02' }))
  await rate(SPIRITED, 8)
  site.put(SECOND, { progress: 1, score: 90 })
  await sync(3)
  sent()
  for (const format of [...FORMATS, 'POINT_10'] as const) {
    site.scoreFormat = format
    await sync(2)
    expect(await nota(SPIRITED)).toBe(8)
  }
  expect(sent()).toEqual([])
  // One she gives there after it is.
  site.runUntil(Date.now())
  site.put(SPIRITED_THERE, { score: 30 })
  await sync()
  expect(await nota(SPIRITED)).toBe(3)
})

test('an edit of something else there is no new Nota', async () => {
  const { site, sync, rate, nota, run, undo } = await aniListScene(useAnime())
  site.runUntil(Date.now())
  site.put(SPIRITED_THERE, { status: 'COMPLETED', progress: 1, score: 70 })
  await sync(2)
  await run(personSeen({ person, film: SPIRITED, watched: '2026-10-02' }))
  await rate(SPIRITED, 10)
  await sync(2)
  expect(site.of(SPIRITED_THERE)?.score).toBe(100)
  site.runUntil(Date.now() + 3_600_000)
  site.put(SPIRITED_THERE, { notes: 'mine' })
  await sync(2)
  expect(await nota(SPIRITED)).toBe(10)
  await undo()
  await sync(2)
  expect(site.of(SPIRITED_THERE)?.score).toBe(70)
  site.put(SPIRITED_THERE, { notes: 'more' })
  await sync(2)
  expect(await nota(SPIRITED)).toBe(10)
  expect(site.of(SPIRITED_THERE)?.score).toBe(70)
})

// Undoing

test('the undo takes back what the Finder wrote, and none of hers', async () => {
  const { site, sync, mark, undo, summary } = await aniListScene(useAnime())
  site.put(SECOND, { status: 'PLANNING', notes: 'mine' })
  site.put(THIRD[1], { progress: 8, score: 90 })
  await sync(2)
  await mark([
    titan(1, 1),
    titan(2, 1),
    titan(2, 2),
    titan(3, 21),
    titan(3, 22),
  ])
  await sync(2)
  expect(site.of(THIRD[1])).toMatchObject({ status: 'COMPLETED' })
  await undo()
  await sync(2)
  expect(site.of(FIRST)).toBeUndefined()
  expect(site.of(SECOND)).toMatchObject({
    status: 'PLANNING',
    progress: 0,
    notes: 'mine',
  })
  expect(site.of(THIRD[1])).toMatchObject({
    status: 'CURRENT',
    progress: 8,
    score: 90,
  })
  expect((await summary()).undo).toBeNull()
})

test.each([
  ['goes back', { progress: 11 }],
  ['drops it', { status: 'DROPPED' }],
  ['gives it a score', { score: 40 }],
] as const)(
  'the undo puts back an entry the Finder moved, but not once she %s',
  async (_, edit) => {
    const { site, sync, mark, undo } = await aniListScene(useAnime())
    for (const own of [SECOND, THIRD[0]])
      site.put(own, { progress: 5, notes: 'mine' })
    await sync(2)
    await mark(
      [6, 7, 8, 9, 10, 11, 12].flatMap((n) => [titan(2, n), titan(3, n)]),
    )
    await sync(2)
    const moved = { status: 'COMPLETED', progress: 12 }
    expect(site.of(SECOND)).toMatchObject(moved)
    site.runUntil(Date.now())
    site.put(SECOND, edit)
    const isLeft = !('score' in edit)
    const done = await undo()
    expect(done).toMatchObject({ status: 'undone' })
    const before = { status: 'CURRENT', progress: 5, notes: 'mine' }
    expect(site.of(THIRD[0])).toMatchObject(before)
    // A score the Finder never wrote there stays, and holds nothing back.
    expect(site.of(SECOND)).toMatchObject({
      ...(isLeft ? moved : before),
      ...edit,
      notes: 'mine',
    })
    expect('left' in done && done.left > 0).toBe(isLeft)
  },
)

test('the undo puts back her exact score, but not over a finer one she gives since', async () => {
  for (const [since, left, after] of [
    [null, 0, 64],
    // Both are an 8 here.
    [83, 1, 83],
  ] as const) {
    const { site, sync, rate, undo } = await aniListScene(useAnime())
    site.scoreFormat = 'POINT_100'
    site.put(SPIRITED_THERE, { status: 'COMPLETED', progress: 1, score: 64 })
    await sync(2)
    await rate(SPIRITED, 8)
    await sync(2)
    expect(site.of(SPIRITED_THERE)?.score).toBe(80)
    if (since) site.put(SPIRITED_THERE, { score: since })
    expect(await undo()).toMatchObject({ status: 'undone', left })
    expect(site.of(SPIRITED_THERE)?.score).toBe(after)
  }
})

test('a show the Finder finished there goes whole with the undo', async () => {
  const { site, sync, mark, undo } = await aniListScene(useAnime())
  await mark(Array.from({ length: 10 }, (_, n) => titan(3, 13 + n)))
  await sync(3)
  expect(site.of(THIRD[1])).toMatchObject({ status: 'COMPLETED', progress: 10 })
  await undo()
  await sync()
  expect(site.of(THIRD[1])).toBeUndefined()
})

// A write whose answer fails

test('an undo whose write fails is tried again, and puts back what was hers', async () => {
  for (const failure of [
    () => aniError(400, 'no'),
    () => aniError(429, 'Too Many Requests.', {}, { 'Retry-After': '120' }),
  ]) {
    vi.useFakeTimers({ toFake: ['Date'] })
    const { site, sync, mark, undo, summary } = await aniListScene(useAnime())
    site.put(SECOND, { progress: 5, score: 87 })
    await sync(2)
    await mark([titan(2, 6), titan(2, 7)])
    await sync(2)
    expect(site.of(SECOND)).toMatchObject({ progress: 7 })
    site.failsWrite(failure())
    expect(await undo()).toMatchObject({ status: 'running' })
    expect(site.of(SECOND)).toMatchObject({ progress: 7 })
    vi.setSystemTime(Date.now() + 3_600_000)
    await sync(2)
    expect(site.of(SECOND)).toMatchObject({ progress: 5, score: 87 })
    expect((await summary()).undo?.changes ?? 0).toBe(0)
    vi.useRealTimers()
  }
})

test.each(['never got there', 'got there'] as const)(
  'a second send that fails and %s does not replace what was hers',
  async (how) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const { site, sync, mark, rate, undo, today } =
      await aniListScene(useAnime())
    site.scoreFormat = 'POINT_100'
    site.put(SPIRITED_THERE, { status: 'COMPLETED', progress: 1, score: 87 })
    site.put(SECOND, { progress: 3 })
    await sync(2)
    await rate(SPIRITED, 5)
    await mark([titan(2, 4)])
    await sync(2)
    expect(site.of(SPIRITED_THERE)?.score).toBe(50)
    expect(site.of(SECOND)?.progress).toBe(4)
    today('2026-11-21')
    await rate(SPIRITED, 6)
    await mark([titan(2, 5)])
    site.failsWrite(aniError(400, 'no'), how === 'got there')
    await sync()
    vi.setSystemTime(Date.now() + 3_600_000)
    await sync(2)
    expect(site.of(SPIRITED_THERE)?.score).toBe(60)
    expect(site.of(SECOND)?.progress).toBe(5)
    vi.setSystemTime(Date.now() + 3_600_000)
    expect(await undo()).toMatchObject({ status: 'undone', left: 0 })
    expect(site.of(SPIRITED_THERE)?.score).toBe(87)
    expect(site.of(SECOND)).toMatchObject({ progress: 3, status: 'CURRENT' })
  },
)

test.each(
  (['CURRENT', 'PAUSED', 'PLANNING', 'DROPPED'] as const).flatMap((status) =>
    [0, 77].map((score) => [status, score] as const),
  ),
)('a film she had as %s with score %i is put back', async (status, score) => {
  const { site, sync, run, undo, sent } = await aniListScene(useAnime())
  site.scoreFormat = 'POINT_100'
  site.put(SPIRITED_THERE, { status, score })
  await sync(2)
  await run(personSeen({ person, film: SPIRITED, watched: '2026-10-02' }))
  await sync(2)
  expect(site.of(SPIRITED_THERE)).toMatchObject({
    status: 'COMPLETED',
    progress: 1,
    completedAt: aniDay('2026-10-02'),
  })
  expect(await undo()).toMatchObject({ status: 'undone', left: 0 })
  const back = {
    status,
    score,
    progress: 0,
    completedAt: { year: null, month: null, day: null },
  }
  expect(site.of(SPIRITED_THERE)).toMatchObject(back)
  sent()
  await sync(3)
  expect(sent()).toEqual([])
  expect(site.of(SPIRITED_THERE)).toMatchObject(back)
})

test.each<[string, Partial<AniEntry>]>([
  ['a date', { startedAt: aniDay('2026-01-01') }],
  ['a finish', { completedAt: aniDay('2026-01-01') }],
  ['notes', { notes: 'mine' }],
  ['a list of hers', { customLists: ['Best'] }],
  ['privacy', { private: true }],
  ['a place off the lists', { hiddenFromStatusLists: true }],
])(
  'an entry the Finder put there stays once she gives it %s',
  async (_, edit) => {
    const { site, sync, mark, undo } = await aniListScene(useAnime())
    await mark([titan(2, 1), titan(2, 2)])
    await sync(2)
    site.put(SECOND, edit)
    const done = await undo()
    expect(done).toMatchObject({ status: 'undone' })
    expect('left' in done && done.left).toBeGreaterThan(0)
    expect(site.of(SECOND)).toMatchObject(edit)
  },
)

test('an undo does not touch how far she is as she sees it again', async () => {
  const { site, sync, mark, undo } = await aniListScene(useAnime())
  site.put(SECOND, { status: 'CURRENT' })
  await sync(2)
  await mark([titan(2, 1)])
  await sync(2)
  expect(site.of(SECOND)?.progress).toBe(1)
  const again = { status: 'REPEATING', repeat: 1, progress: 1 } as const
  site.put(SECOND, again)
  const done = await undo()
  expect('left' in done && done.left).toBeGreaterThan(0)
  expect(site.of(SECOND)).toMatchObject(again)
})

test('episodes she took out here after she went back there return as far as she had them', async () => {
  const { site, sync, mark, unmark, undo } = await aniListScene(useAnime())
  site.put(SECOND, { progress: 1 })
  await sync(2)
  await mark([titan(2, 2), titan(2, 3)])
  await sync(2)
  expect(site.of(SECOND)?.progress).toBe(3)
  site.put(SECOND, { progress: 2 })
  await sync(2)
  await unmark([titan(2, 1), titan(2, 2)])
  await sync(2)
  expect(site.of(SECOND)?.progress).toBe(0)
  await undo()
  expect(site.of(SECOND)?.progress).toBe(1)
})

test('her score comes back also where she has moved the rest', async () => {
  const { site, sync, rate, undo, run } = await aniListScene(useAnime())
  site.scoreFormat = 'POINT_100'
  site.put(SPIRITED_THERE, { status: 'CURRENT', score: 87 })
  await sync(2)
  await run(personSeen({ person, film: SPIRITED, watched: '2026-10-02' }))
  await rate(SPIRITED, 5)
  await sync(2)
  expect(site.of(SPIRITED_THERE)).toMatchObject({ progress: 1, score: 50 })
  site.put(SPIRITED_THERE, { status: 'PAUSED' })
  const done = await undo()
  expect('left' in done && done.left).toBeGreaterThan(0)
  expect(site.of(SPIRITED_THERE)).toMatchObject({
    status: 'PAUSED',
    progress: 1,
    score: 87,
  })
})

test('a score she gives after an undo whose answer was lost is hers', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  const { site, sync, rate, run, undo, today } = await aniListScene(useAnime())
  site.scoreFormat = 'POINT_100'
  site.put(SPIRITED_THERE, { status: 'COMPLETED', progress: 1 })
  await sync(2)
  await rate(SPIRITED, 9)
  await sync(2)
  expect(site.of(SPIRITED_THERE)?.score).toBe(90)
  vi.setSystemTime(Date.now() + 3_600_000)
  site.failsWrite(aniError(408, 'no'), true)
  expect(await undo()).toMatchObject({ status: 'running' })
  vi.setSystemTime(Date.now() + 3_600_000)
  await sync(2)
  expect(site.of(SPIRITED_THERE)?.score).toBe(0)
  // Just what the Finder had put there, and now hers.
  site.runUntil(Date.now())
  site.put(SPIRITED_THERE, { score: 90 })
  await sync(2)
  vi.setSystemTime(Date.now() + 86_400_000)
  today('2026-12-05')
  await run(personRate({ person, ratings: [{ film: SPIRITED, rating: 4 }] }))
  await sync(2)
  expect(site.of(SPIRITED_THERE)?.score).toBe(40)
  await undo()
  expect(site.of(SPIRITED_THERE)?.score).toBe(90)
})

test('another score of hers stays, and the rest goes back', async () => {
  const { site, sync, run, rate, undo } = await aniListScene(useAnime())
  site.scoreFormat = 'POINT_100'
  site.put(SPIRITED_THERE, { status: 'CURRENT', score: 87 })
  await sync(2)
  await run(personSeen({ person, film: SPIRITED, watched: '2026-10-02' }))
  await rate(SPIRITED, 5)
  await sync(2)
  expect(site.of(SPIRITED_THERE)).toMatchObject({ progress: 1, score: 50 })
  site.put(SPIRITED_THERE, { score: 30 })
  expect(await undo()).toMatchObject({ status: 'undone', left: 1 })
  expect(site.of(SPIRITED_THERE)).toMatchObject({
    status: 'CURRENT',
    progress: 0,
    score: 30,
    completedAt: { year: null, month: null, day: null },
  })
})

test('one she gave a score stays with it, and the episodes go', async () => {
  const { site, sync, mark, undo } = await aniListScene(useAnime())
  await mark([titan(2, 1), titan(2, 2)])
  await sync(2)
  site.put(SECOND, { score: 40 })
  expect(await undo()).toMatchObject({ status: 'undone', left: 0 })
  expect(site.of(SECOND)).toMatchObject({ progress: 0, score: 40 })
})

test('an entry nobody knows whose it is stays, and is counted as left', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  const { site, sync, rate, run, undo, today } = await aniListScene(useAnime())
  site.scoreFormat = 'POINT_100'
  await run(personSeen({ person, film: SPIRITED, watched: '2026-10-02' }))
  await rate(SPIRITED, 9)
  // The Finder's entry gets there, and its answer does not come back.
  site.failsWrite(aniError(400, 'no'), true)
  await sync()
  site.put(SPIRITED_THERE, { score: 87 })
  vi.setSystemTime(Date.now() + 3_600_000)
  await sync(2)
  today('2026-11-21')
  await rate(SPIRITED, 8)
  await sync(2)
  expect(site.of(SPIRITED_THERE)?.score).toBe(80)
  const done = await undo()
  expect(done).toMatchObject({ status: 'undone' })
  expect('left' in done && done.left).toBeGreaterThan(0)
  expect(site.of(SPIRITED_THERE)).toMatchObject({
    status: 'COMPLETED',
    score: 87,
  })
})

test('a film she edited since stays as she has it, and the page can say so', async () => {
  const { site, sync, run, undo, summary } = await aniListScene(useAnime())
  site.scoreFormat = 'POINT_100'
  site.put(SPIRITED_THERE, { status: 'PLANNING', score: 77 })
  await sync(2)
  await run(personSeen({ person, film: SPIRITED, watched: '2026-10-02' }))
  await sync(2)
  // She corrects the day.
  site.put(SPIRITED_THERE, { completedAt: aniDay('2026-11-01') })
  const done = await undo()
  expect(done).toMatchObject({ status: 'undone', undone: 0 })
  const left = 'left' in done ? done.left : 0
  expect(left).toBeGreaterThan(0)
  expect(site.of(SPIRITED_THERE)).toMatchObject({
    status: 'COMPLETED',
    score: 77,
    progress: 1,
    completedAt: aniDay('2026-11-01'),
  })
  expect((await summary()).undo).toMatchObject({ changes: 0, stayed: left })
})

test('a film she finishes herself, after a send of it that never got there, stays', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  const { site, sync, run, undo } = await aniListScene(useAnime())
  site.put(SPIRITED_THERE, { notes: 'mine' })
  await sync(2)
  await run(personSeen({ person, film: SPIRITED, watched: '2026-10-02' }))
  site.failsWrite(aniError(400, 'no'))
  await sync()
  site.put(SPIRITED_THERE, { status: 'COMPLETED', progress: 1 })
  await undo()
  vi.setSystemTime(Date.now() + 3_600_000)
  await sync(2)
  expect(site.of(SPIRITED_THERE)).toMatchObject({
    status: 'COMPLETED',
    progress: 1,
    notes: 'mine',
  })
})

test.each([
  ['as it was sent', {}],
  ['as she has it by then', { status: 'COMPLETED', progress: 1 }],
] as const)(
  'one whose answer was lost and that a read finds, %s, is not the same she makes later',
  async (_, edit) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const { site, sync, run, rate, undo } = await aniListScene(useAnime())
    site.scoreFormat = 'POINT_100'
    await run(watchlistAdd({ person, film: SPIRITED }))
    site.failsWrite(aniError(400, 'no'), true)
    await sync()
    const { id, ...ofFinder } = site.of(SPIRITED_THERE)!
    expect(ofFinder.status).toBe('PLANNING')
    vi.setSystemTime(Date.now() + 3_600_000)
    site.put(SPIRITED_THERE, edit)
    await sync()
    // She takes the Finder's out, and makes one of her own that is the same.
    site.remove(SPIRITED_THERE)
    site.put(SPIRITED_THERE, ofFinder)
    expect(site.of(SPIRITED_THERE)!.id).not.toBe(id)
    await run(personSeen({ person, film: SPIRITED, watched: '2026-10-02' }))
    await rate(SPIRITED, 5)
    await sync(2)
    expect(site.of(SPIRITED_THERE)).toMatchObject({ score: 50 })
    vi.setSystemTime(Date.now() + 3_600_000)
    await undo()
    expect(site.of(SPIRITED_THERE)).toMatchObject({
      status: 'PLANNING',
      progress: 0,
      score: 0,
    })
  },
)
