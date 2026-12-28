// What the Finder leaves alone on AniList (#4198): a title AniList stops telling of, and what she changes there while a sync runs.
import { afterEach, expect, test, vi } from 'vite-plus/test'
import { useAnime } from '../anime-shows.ts'
import { personSeen } from '../../src/index.ts'
import {
  aniError,
  type AniListSite,
  type AniMedia,
} from '../sources/anilist-site.ts'
import { FakeService } from '../sources/fake-service.ts'
import {
  aniListScene,
  SECOND,
  SPIRITED,
  SPIRITED_THERE,
  THIRD,
  titan,
} from './anilist-scene.ts'
import { liveOf, person } from './two-services.ts'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

// A title it stops telling of

test.each<[string, Partial<AniMedia>]>([
  ['adult', { isAdult: true }],
  ['with no word of whether it is adult', { isAdult: null }],
  ['with no title', { unknown: true }],
])('one that comes %s later is not one she took out', async (_, now) => {
  const simkl = new FakeService({
    id: 'simkl',
    numbers: ['mal'],
    sinceCursor: false,
  }).connect(person)
  const { site, sync, mark, rate, nota, seen, history, undo, sent } =
    await aniListScene(useAnime(), { others: [liveOf(simkl)] })
  site.put(SECOND, { progress: 3, score: 90 })
  site.put(SPIRITED_THERE, { status: 'COMPLETED', progress: 1, score: 80 })
  await sync(2)
  await mark([titan(2, 4)])
  await sync(2)
  expect(site.of(SECOND)?.progress).toBe(4)
  const there = [SECOND, SPIRITED_THERE].map((id) => site.media.get(id)!)
  const list = () =>
    JSON.stringify([...simkl.list(person)].map((one) => ({ ...one, at: 0 })))
  const before = [await history(), list()]
  const entries = JSON.stringify([...site.entries.values()])
  for (const one of there) site.knows({ ...one, ...now })
  await sync(3)
  expect([await history(), list()]).toEqual(before)
  expect([await nota(SPIRITED), await seen(SPIRITED)]).toEqual([8, true])
  // Nothing goes to it, and what is new here waits.
  sent()
  await mark([titan(2, 5)])
  await rate(SPIRITED, 3)
  await sync(2)
  expect(sent()).toEqual([])
  expect(JSON.stringify([...site.entries.values()])).toBe(entries)
  // It goes on once AniList tells of it again.
  for (const one of there) site.knows(one)
  await sync(3)
  expect(await history()).toEqual([1, 2, 3, 4, 5].map((n) => titan(2, n)))
  expect(site.of(SECOND)).toMatchObject({ progress: 5, score: 90 })
  expect(site.of(SPIRITED_THERE)).toMatchObject({ score: 30 })
  // The undo leaves it, and says so.
  for (const one of there) site.knows({ ...one, ...now })
  sent()
  expect(await undo()).toMatchObject({ status: 'undone', undone: 0, left: 3 })
  await sync(2)
  expect(sent()).toEqual([])
  expect(site.of(SECOND)).toMatchObject({ progress: 5, score: 90 })
})

// What she changes while a sync runs

type Scene = Awaited<ReturnType<typeof aniListScene>>
const changes: Record<
  string,
  {
    here: (scene: Scene) => Promise<unknown>
    there: (scene: Scene) => unknown
    is: object | undefined
  }
> = {
  'she pauses it': {
    here: ({ mark }) => mark([titan(2, 6)]),
    there: ({ site }) => site.put(SECOND, { status: 'PAUSED' }),
    is: { status: 'PAUSED', progress: 5 },
  },
  'she drops it': {
    here: ({ mark }) =>
      mark(Array.from({ length: 7 }, (_, n) => titan(2, 6 + n))),
    there: ({ site }) => site.put(SECOND, { status: 'DROPPED' }),
    is: { status: 'DROPPED', progress: 5 },
  },
  'she goes further': {
    here: ({ mark }) => mark([titan(2, 6)]),
    there: ({ site }) => site.put(SECOND, { progress: 9 }),
    is: { progress: 9 },
  },
  'she goes further than what was taken out here': {
    here: ({ unmark }) => unmark([titan(2, 5)]),
    there: ({ site }) => site.put(SECOND, { progress: 9 }),
    is: { progress: 9 },
  },
  'she sees it again': {
    here: ({ mark }) => mark([titan(2, 6)]),
    there: ({ site }) =>
      site.put(SECOND, { status: 'REPEATING', repeat: 1, progress: 1 }),
    is: { status: 'REPEATING', repeat: 1, progress: 1 },
  },
  'she takes it out': {
    here: ({ mark }) => mark([titan(2, 6)]),
    there: ({ site }) => site.remove(SECOND),
    is: undefined,
  },
}

test.each(Object.entries(changes))(
  'a write looks at what is there right before it: %s',
  async (_, { here, there, is }) => {
    const scene = await aniListScene(useAnime())
    const { site, sync } = scene
    site.put(SECOND, { progress: 5 })
    await sync(2)
    await here(scene)
    const asked: string[] = []
    site.beforeAnswer = (what) => {
      // After the list was read, before the Finder looks at the entry.
      if (what.startsWith('Viewer Page') && !asked.includes(what)) there(scene)
      asked.push(what)
    }
    await sync()
    expect(asked.some((what) => what.startsWith('Viewer Page'))).toBe(true)
    const now = site.of(SECOND)
    expect(now && { ...now, ...is }).toEqual(now)
    expect(now === undefined).toBe(is === undefined)
  },
)

test('a score she gives while a sync runs stays, and is her Nota then', async () => {
  const { site, sync, rate, nota, today } = await aniListScene(useAnime())
  site.scoreFormat = 'POINT_100'
  site.put(SPIRITED_THERE, { status: 'COMPLETED', progress: 1, score: 87 })
  await sync(2)
  await rate(SPIRITED, 5)
  today('2026-11-21')
  let once = false
  site.beforeAnswer = (what) => {
    if (once || !what.startsWith('Viewer Page')) return
    once = true
    site.runUntil(Date.now() + 86_400_000)
    site.put(SPIRITED_THERE, { score: 34 })
  }
  await sync()
  expect(once).toBe(true)
  expect(site.of(SPIRITED_THERE)?.score).toBe(34)
  site.beforeAnswer = null
  await sync(2)
  expect(site.of(SPIRITED_THERE)?.score).toBe(34)
  expect(await nota(SPIRITED)).toBe(3)
})

test('an entry the Finder is taking out stays once she gives it something', async () => {
  const { site, sync, mark, unmark } = await aniListScene(useAnime())
  await mark([titan(3, 13)])
  await sync(2)
  expect(site.of(THIRD[1])?.progress).toBe(1)
  await unmark([titan(3, 13)])
  let once = false
  site.beforeAnswer = (what) => {
    if (once || !what.startsWith('Viewer Page')) return
    once = true
    site.put(THIRD[1], { score: 70 })
  }
  await sync()
  expect(once).toBe(true)
  expect(site.of(THIRD[1])).toMatchObject({ score: 70 })
})

// A title that is not in her list any more

test.each<[string, (site: AniListSite) => void]>([
  ['a setting of her account hides it', (site) => site.hides.add(SECOND)],
  [
    'AniList has it no more',
    (site) => {
      site.media.delete(SECOND)
      site.media.delete(SPIRITED_THERE)
    },
  ],
  [
    'it is adult now, and hidden',
    (site) => {
      site.knows({ ...site.media.get(SECOND)!, isAdult: true })
      site.hides.add(SECOND)
    },
  ],
])('one her list lacks is not one she took out: %s', async (_, hide) => {
  const simkl = new FakeService({
    id: 'simkl',
    numbers: ['mal'],
    sinceCursor: false,
  }).connect(person)
  const { site, sync, mark, history, seen, undo, sent } = await aniListScene(
    useAnime(),
    { others: [liveOf(simkl)] },
  )
  site.put(SECOND, { progress: 3, score: 90 })
  site.put(SPIRITED_THERE, { status: 'COMPLETED', progress: 1 })
  await sync(2)
  await mark([titan(2, 4)])
  await sync(2)
  const list = JSON.stringify(simkl.list(person))
  const before = await history()
  expect(before).toHaveLength(4)
  hide(site)
  sent()
  await sync(3)
  expect(await history()).toEqual(before)
  expect(await seen(SPIRITED)).toBe(true)
  expect(JSON.stringify(simkl.list(person))).toBe(list)
  const done = await undo()
  expect(done).toMatchObject({ status: 'undone', undone: 0, left: 1 })
  expect(sent()).toEqual([])
})

test('one she took out leaves, but not while AniList does not answer of it', async () => {
  const { site, sync, history, summary } = await aniListScene(useAnime())
  site.put(SECOND, { progress: 3 })
  site.put(THIRD[1], { progress: 2 })
  site.put(SPIRITED_THERE, { status: 'COMPLETED', progress: 1 })
  await sync(2)
  expect(await history()).toHaveLength(5)
  site.remove(THIRD[1])
  // Her list comes, and the question after it does not.
  site.answers.push(
    () => null,
    () => aniError(500, 'no'),
    () => aniError(500, 'no'),
    () => aniError(500, 'no'),
  )
  await sync()
  expect(await history()).toHaveLength(5)
  expect((await summary()).stopped).toBeNull()
  site.answers.length = 0
  await sync()
  expect(await history()).toHaveLength(3)
})

test('a title no question gets an answer about stops nothing else', async () => {
  const { site, sync, history, seen, summary, mark, undo } =
    await aniListScene(useAnime())
  site.put(SECOND, { progress: 3 })
  site.put(THIRD[1], { progress: 2 })
  site.put(SPIRITED_THERE, { status: 'COMPLETED', progress: 1 })
  await sync(2)
  // One is hidden and breaks every question that names it; she took out the other.
  site.hides.add(SPIRITED_THERE)
  site.breaks.add(SPIRITED_THERE)
  site.remove(THIRD[1])
  await mark([titan(2, 4)])
  await sync(2)
  expect(await history()).toHaveLength(4)
  expect(await seen(SPIRITED)).toBe(true)
  expect(site.of(SECOND)?.progress).toBe(4)
  expect(await summary()).toMatchObject({ stopped: null })
  expect(await undo()).toMatchObject({ status: 'undone' })
  expect(site.of(SECOND)?.progress).toBe(3)
}, 20_000)

// As they meet

test('the Nota she has here stays as they meet, and hers there comes back with the undo', async () => {
  const { site, sync, rate, run, nota, undo } = await aniListScene(useAnime())
  site.scoreFormat = 'POINT_100'
  await run(personSeen({ person, film: SPIRITED, watched: '2026-10-02' }))
  await rate(SPIRITED, 6)
  // An edit of something else there is newer than the Nota here.
  site.runUntil(Date.now() + 86_400_000)
  site.put(SPIRITED_THERE, { status: 'COMPLETED', progress: 1, score: 87 })
  await sync()
  expect(await nota(SPIRITED)).toBe(6)
  await sync(2)
  expect(await nota(SPIRITED)).toBe(6)
  expect(site.of(SPIRITED_THERE)?.score).toBe(60)
  // Another edit is no new Nota, and a new score is one.
  site.put(SPIRITED_THERE, { notes: 'mine' })
  await sync(2)
  expect(await nota(SPIRITED)).toBe(6)
  expect(await undo()).toMatchObject({ status: 'undone' })
  expect(site.of(SPIRITED_THERE)).toMatchObject({ score: 87, notes: 'mine' })
  await sync(2)
  expect(await nota(SPIRITED)).toBe(6)
  site.put(SPIRITED_THERE, { score: 40 })
  await sync(2)
  expect(await nota(SPIRITED)).toBe(4)
})

test('a send of the Nota that fails as they meet does not bring hers in', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  const { site, sync, rate, run, nota } = await aniListScene(useAnime())
  await run(personSeen({ person, film: SPIRITED, watched: '2026-10-02' }))
  await rate(SPIRITED, 6)
  site.runUntil(Date.now() + 86_400_000)
  site.put(SPIRITED_THERE, { status: 'COMPLETED', progress: 1, score: 90 })
  site.failsWrite(aniError(400, 'no'))
  await sync()
  site.put(SPIRITED_THERE, { notes: 'mine' })
  vi.setSystemTime(Date.now() + 3_600_000)
  await sync(2)
  expect(await nota(SPIRITED)).toBe(6)
  expect(site.of(SPIRITED_THERE)).toMatchObject({ score: 60, notes: 'mine' })
})

test('a title AniList kept back as they met meets the Finder later, by the same rule', async () => {
  const { site, sync, rate, run, nota, undo } = await aniListScene(useAnime())
  site.scoreFormat = 'POINT_100'
  await run(personSeen({ person, film: SPIRITED, watched: '2026-10-02' }))
  await rate(SPIRITED, 6)
  site.runUntil(Date.now() + 86_400_000)
  site.put(SECOND, { progress: 1 })
  site.put(SPIRITED_THERE, { status: 'COMPLETED', progress: 1, score: 87 })
  const film = site.media.get(SPIRITED_THERE)!
  site.knows({ ...film, isAdult: true })
  await sync(2)
  expect(site.of(SPIRITED_THERE)?.score).toBe(87)
  site.knows(film)
  await sync(2)
  expect(await nota(SPIRITED)).toBe(6)
  expect(site.of(SPIRITED_THERE)?.score).toBe(60)
  expect(await undo()).toMatchObject({ status: 'undone' })
  expect(site.of(SPIRITED_THERE)?.score).toBe(87)
})

test('a first sync cut before the agreement is written leaves the next one the first', async () => {
  const simkl = new FakeService({
    id: 'simkl',
    numbers: ['mal'],
    sinceCursor: false,
  }).connect(person, [
    {
      change: 'watched',
      title: { kind: 'show', ids: { mal: '25777' }, number: 1, anime: true },
      at: '2026-10-02',
    },
  ])
  const live = liveOf(simkl)
  const anime = useAnime()
  /** Simkl leaves right after both lists were kept. */
  let cut: 'off' | 'on' | 'done' = 'on'
  const kept = () =>
    ['anilist', 'simkl'].every((id) =>
      anime.fixture.docs
        .list('connected-services')
        .some((path) => path.endsWith(`/${id}.json`)),
    )
  const { site, sync, rate, run, nota, undo } = await aniListScene(anime, {
    others: [
      {
        ...live,
        connection: {
          ...live.connection,
          lastSync: async (who, lease) => {
            if (cut === 'done' && lease) return null
            if (cut === 'on' && kept()) cut = 'done'
            return live.connection.lastSync!(who, lease)
          },
        },
      },
    ],
  })
  site.scoreFormat = 'POINT_100'
  await run(personSeen({ person, film: SPIRITED, watched: '2026-10-02' }))
  await rate(SPIRITED, 6)
  site.runUntil(Date.now() + 86_400_000)
  site.put(SPIRITED_THERE, { status: 'COMPLETED', progress: 1, score: 87 })
  await sync()
  expect(cut).toBe('done')
  // Her list is kept, and nothing was agreed on.
  const files = anime.fixture.docs.list('connected-services')
  expect(files.filter((path) => path.includes('agree'))).toEqual([])
  expect(site.of(SPIRITED_THERE)?.score).toBe(87)
  cut = 'off'
  await sync(2)
  expect(await nota(SPIRITED)).toBe(6)
  expect(site.of(SPIRITED_THERE)?.score).toBe(60)
  expect(await undo()).toMatchObject({ status: 'undone' })
  expect(site.of(SPIRITED_THERE)?.score).toBe(87)
})
