// An entry of hers that the Finder took out of AniList, and the undo that puts it there again (#4198).
import { afterEach, expect, test, vi } from 'vite-plus/test'
import { personSeen, watchlistAdd, watchlistRemove } from '../../src/index.ts'
import { useAnime } from '../anime-shows.ts'
import {
  aniDay,
  aniError,
  type AniEntry,
  type AniListSite,
} from '../sources/anilist-site.ts'
import { FakeService } from '../sources/fake-service.ts'
import {
  aniListScene,
  SECOND,
  SPIRITED,
  SPIRITED_THERE,
  titan,
} from './anilist-scene.ts'
import { liveOf, person } from './two-services.ts'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const film = SPIRITED
/** What she has in an entry, whichever one it is. */
const own = (site: AniListSite, id: number) => {
  const {
    id: _id,
    updatedAt: _updated,
    createdAt: _created,
    ...is
  } = site.of(id) ?? ({} as AniEntry)
  return is
}

/** Hers there and here, and taken out in the Finder. */
type Anime = ReturnType<typeof useAnime>
const takenOut = async (anime: Anime, more: Partial<AniEntry> = {}) => {
  vi.useFakeTimers({ toFake: ['Date'] })
  const scene = await aniListScene(anime)
  const { site, sync, run } = scene
  site.scoreFormat = 'POINT_100'
  site.put(SPIRITED_THERE, { status: 'PLANNING', ...more })
  await run(watchlistAdd({ person, film }))
  await sync(2)
  const was = own(site, SPIRITED_THERE)
  await run(watchlistRemove({ person, film }))
  return { ...scene, was }
}

const later = () => vi.setSystemTime(Date.now() + 3_600_000)

test.each<[string, Partial<AniEntry>]>([
  ['with nothing else', {}],
  ['that she kept private', { private: true, hiddenFromStatusLists: true }],
  [
    'with a day, or a part of one',
    {
      startedAt: aniDay('2026-01-02'),
      completedAt: { year: 2024, month: null, day: null },
    },
  ],
])('one she wanted to see, %s, comes back whole', async (_, more) => {
  const { site, sync, undo, sent, was, summary } = await takenOut(
    useAnime(),
    more,
  )
  await sync(2)
  expect(site.of(SPIRITED_THERE)).toBeUndefined()
  expect((await summary()).undo).toMatchObject({ changes: 1 })
  expect(await undo()).toEqual({ status: 'undone', undone: 1, left: 0 })
  expect(own(site, SPIRITED_THERE)).toEqual(was)
  sent()
  later()
  await sync(3)
  expect(sent()).toEqual([])
  expect(own(site, SPIRITED_THERE)).toEqual(was)
})

/** Taken out of Simkl, which takes it out here and there. */
const outOfSimkl = async (
  anime: Anime,
  id: number,
  mal: string,
  entry: Partial<AniEntry>,
  first?: (scene: Awaited<ReturnType<typeof aniListScene>>) => Promise<unknown>,
) => {
  const simkl = new FakeService({
    id: 'simkl',
    numbers: ['mal'],
    sinceCursor: false,
  }).connect(person)
  const scene = await aniListScene(anime, { others: [liveOf(simkl)] })
  const { site, sync } = scene
  site.scoreFormat = 'POINT_100'
  site.put(id, entry)
  await sync(3)
  const was = own(site, id)
  await first?.(scene)
  const list = simkl.list(person)
  for (const { change, title } of list)
    if (title.ids.mal === mal)
      simkl.does(person, {
        change:
          change === 'watched'
            ? 'unwatched'
            : change === 'rated'
              ? 'unrated'
              : 'unlisted',
        title,
      })
  await sync(3)
  return { ...scene, was }
}

test.each<[string, number, string, Partial<AniEntry>]>([
  [
    'a film she finished',
    SPIRITED_THERE,
    '199',
    {
      status: 'COMPLETED',
      progress: 1,
      score: 87,
      completedAt: aniDay('2025-05-05'),
    },
  ],
  [
    'a show she is watching',
    SECOND,
    '25777',
    {
      status: 'CURRENT',
      progress: 3,
      score: 87,
      startedAt: aniDay('2025-05-05'),
    },
  ],
  [
    'a show she finished',
    SECOND,
    '25777',
    {
      status: 'COMPLETED',
      progress: 12,
      score: 64,
      startedAt: aniDay('2025-05-05'),
      completedAt: aniDay('2025-06-05'),
    },
  ],
])(
  'one taken out on another service comes back there: %s',
  async (_, id, mal, entry) => {
    const { site, sync, undo, summary, was, history } = await outOfSimkl(
      useAnime(),
      id,
      mal,
      entry,
    )
    expect((await summary()).stopped).toBeNull()
    // A show may stay, with nothing in it.
    expect(site.of(id)?.progress ?? 0).toBe(0)
    const here = await history()
    expect(await undo()).toMatchObject({ status: 'undone', left: 0 })
    expect(own(site, id)).toEqual(was)
    await sync(3)
    expect(own(site, id)).toEqual(was)
    expect(await history()).toEqual(here)
  },
)

const FINISHED: Partial<AniEntry> = {
  status: 'COMPLETED',
  progress: 1,
  score: 87,
  completedAt: aniDay('2025-05-05'),
}
const PLANNED: Partial<AniEntry> = { status: 'PLANNING', score: 87 }

test.each<[string, number, string, Partial<AniEntry>, Partial<AniEntry>]>([
  [
    'a film, planned and with a score',
    SPIRITED_THERE,
    '199',
    FINISHED,
    { status: 'PLANNING', score: 40 },
  ],
  ['a film, dropped', SPIRITED_THERE, '199', FINISHED, { status: 'DROPPED' }],
  [
    'a planned part, with another score',
    SECOND,
    '25777',
    PLANNED,
    { status: 'PLANNING', score: 40 },
  ],
])(
  'an undo leaves what she made again there: %s',
  async (_, id, mal, was, again) => {
    const { site, sync, undo } = await outOfSimkl(useAnime(), id, mal, was)
    expect(site.of(id)).toBeUndefined()
    vi.useFakeTimers({ toFake: ['Date'] })
    later()
    site.runUntil(Date.now())
    site.put(id, again)
    const hers = own(site, id)
    expect(await undo()).toMatchObject({ status: 'undone', undone: 0 })
    expect(own(site, id)).toEqual(hers)
    later()
    await sync(3)
    expect(own(site, id)).toEqual(hers)
  },
)

test('what she had before the Finder wrote on it is what comes back', async () => {
  const { site, sync, undo, was, seen } = await outOfSimkl(
    useAnime(),
    SPIRITED_THERE,
    '199',
    {
      status: 'COMPLETED',
      progress: 1,
      score: 87,
      completedAt: aniDay('2025-05-05'),
    },
    async ({ site, rate, sync }) => {
      await rate(film, 5)
      await sync(2)
      expect(site.of(SPIRITED_THERE)?.score).toBe(50)
    },
  )
  expect(site.of(SPIRITED_THERE)).toBeUndefined()
  const here = await seen(film)
  expect(await undo()).toMatchObject({ status: 'undone', left: 0 })
  expect(own(site, SPIRITED_THERE)).toEqual(was)
  await sync(3)
  expect(own(site, SPIRITED_THERE)).toEqual(was)
  expect(await seen(film)).toBe(here)
})

test.each([
  ['the write does not get there', 'mutation', false],
  ['nobody hears that the write got there', 'mutation', true],
  ['AniList does not say whether it is out', 'question', false],
] as const)(
  'the undo waits, and puts it back later, when %s',
  async (_, what, lands) => {
    const { site, sync, undo, summary, was } = await takenOut(useAnime(), {
      startedAt: aniDay('2026-01-02'),
    })
    await sync(2)
    expect(site.of(SPIRITED_THERE)).toBeUndefined()
    if (what === 'mutation') site.failsWrite(aniError(400, 'no'), lands)
    else site.answers.push(() => null, aniError(400, 'no'))
    expect(await undo()).toMatchObject({ status: 'running' })
    expect((await summary()).undo).toMatchObject({ running: true })
    later()
    await sync(2)
    expect(own(site, SPIRITED_THERE)).toEqual(was)
    expect((await summary()).undo?.stayed ?? 0).toBe(0)
    later()
    await sync(2)
    expect(own(site, SPIRITED_THERE)).toEqual(was)
  },
)

test.each([false, true])(
  'one whose removal nobody answered comes back (it got there: %s)',
  async (lands) => {
    const { site, sync, undo, was } = await takenOut(useAnime(), {
      startedAt: aniDay('2026-01-02'),
    })
    site.failsWrite(aniError(400, 'no'), lands)
    await sync()
    later()
    await sync(2)
    expect(site.of(SPIRITED_THERE)).toBeUndefined()
    later()
    expect(await undo()).toMatchObject({ status: 'undone', left: 0 })
    expect(own(site, SPIRITED_THERE)).toEqual(was)
  },
)

test.each<[string, Partial<AniEntry>]>([
  ['in another list', { status: 'PAUSED', score: 20 }],
  [
    'as seen, with its score and days',
    {
      status: 'COMPLETED',
      progress: 1,
      score: 90,
      startedAt: aniDay('2026-11-01'),
      completedAt: aniDay('2026-11-02'),
    },
  ],
])(
  'one she has added again since, %s, is hers and stays whole',
  async (_, again) => {
    const { site, sync, undo } = await takenOut(useAnime(), {
      startedAt: aniDay('2026-01-02'),
    })
    await sync(2)
    site.put(SPIRITED_THERE, again)
    const now = own(site, SPIRITED_THERE)
    const done = await undo()
    expect(done).toMatchObject({ status: 'undone', undone: 0 })
    expect('left' in done && done.left).toBeGreaterThan(0)
    expect(own(site, SPIRITED_THERE)).toEqual(now)
    await sync(2)
    expect(own(site, SPIRITED_THERE)).toEqual(now)
  },
)

test('one she added again and took out herself does not come back', async () => {
  const { site, sync, undo } = await takenOut(useAnime(), {
    startedAt: aniDay('2026-01-02'),
  })
  await sync(2)
  site.runUntil(Date.now() + 60_000)
  site.put(SPIRITED_THERE, { status: 'PAUSED' })
  await sync(2)
  site.remove(SPIRITED_THERE)
  await sync(2)
  await undo()
  expect(site.of(SPIRITED_THERE)).toBeUndefined()
})

test('one the Finder puts there again keeps what she had, and the undo gives all of it back', async () => {
  const { site, sync, run, undo, was } = await takenOut(useAnime(), {
    private: true,
    startedAt: aniDay('2026-01-02'),
  })
  await sync(2)
  expect(site.of(SPIRITED_THERE)).toBeUndefined()
  await run(personSeen({ person, film, watched: '2026-10-02' }))
  later()
  await sync(2)
  expect(site.of(SPIRITED_THERE)).toMatchObject({
    status: 'COMPLETED',
    private: true,
    startedAt: aniDay('2026-01-02'),
    completedAt: aniDay('2026-10-02'),
  })
  later()
  expect(await undo()).toMatchObject({ status: 'undone', left: 0 })
  expect(own(site, SPIRITED_THERE)).toEqual(was)
})

test('one the Finder put there is not put back once the Finder took it out', async () => {
  const { site, sync, mark, unmark, undo } = await aniListScene(useAnime())
  await mark([titan(2, 1)])
  await sync(2)
  await unmark([titan(2, 1)])
  await sync(2)
  await undo()
  expect(site.of(SECOND)?.progress ?? 0).toBe(0)
})

// The empty date

test.each<[string, (site: AniListSite) => void]>([
  ['refuses the entry', (site) => (site.emptyDays = 'refused')],
  ['refuses the whole request', (site) => (site.emptyDays = 'bad')],
  ['leaves the day there', (site) => (site.emptyDays = 'ignored')],
  [
    'answers the entry with a 400 of no rule',
    (site) => (site.emptyDays = { status: 400 }),
  ],
  [
    'answers the entry with a 500',
    (site) => (site.emptyDays = { status: 500 }),
  ],
  [
    'answers the whole request with a 500',
    (site) => (site.emptyDays = { status: 500, whole: true }),
  ],
])('a day AniList does not empty holds nothing back: it %s', async (_, set) => {
  const { site, sync, run, mark, undo, summary, sent } =
    await aniListScene(useAnime())
  site.scoreFormat = 'POINT_100'
  site.put(SPIRITED_THERE, { status: 'PLANNING', score: 77 })
  site.put(SECOND, { progress: 3 })
  await sync(2)
  await run(personSeen({ person, film, watched: '2026-10-02' }))
  await mark([titan(2, 4)])
  await sync(2)
  set(site)
  expect(await undo()).toMatchObject({ status: 'undone', left: 1 })
  expect(own(site, SPIRITED_THERE)).toMatchObject({
    status: 'PLANNING',
    score: 77,
    progress: 0,
    completedAt: aniDay('2026-10-02'),
  })
  expect(site.of(SECOND)?.progress).toBe(3)
  expect((await summary()).undo).toMatchObject({ changes: 0, stayed: 1 })
  sent()
  await sync(3)
  expect(sent()).toEqual([])
  expect(await undo()).toEqual({ status: 'nothing' })
})
