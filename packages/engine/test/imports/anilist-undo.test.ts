// The Notas on AniList's five scales, and the undo of what the Finder wrote there (#4198), over `AniListSite`.
import { afterEach, expect, test, vi } from 'vite-plus/test'
import { personSeen } from '../../src/index.ts'
import { useAnime } from '../anime-shows.ts'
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
