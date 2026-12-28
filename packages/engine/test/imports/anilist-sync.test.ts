// Her AniList and the Finder (#4198), over `AniListSite`: what comes in, what goes there, and what never does.
import { afterEach, expect, test, vi } from 'vite-plus/test'
import {
  forgetService,
  personSeen,
  syncService,
  watchlistAdd,
  watchlistRemove,
  type ServiceChange,
} from '../../src/index.ts'
import { TITAN, useAnime } from '../anime-shows.ts'
import { aniDay, aniError } from '../sources/anilist-site.ts'
import { FakeService } from '../sources/fake-service.ts'
import {
  ADULT,
  FIRST,
  SECOND,
  SPIRITED,
  SPIRITED_THERE,
  THIRD,
  titan,
  aniListScene,
} from './anilist-scene.ts'
import { liveOf, person } from './two-services.ts'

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

// Reading

test('progress, Nota, state and the days she started and finished come in', async () => {
  const { site, sync, history, seen, nota, states, summary, sent, fixture } =
    await aniListScene(useAnime())
  site
    .put(FIRST, {
      status: 'COMPLETED',
      progress: 25,
      score: 87,
      startedAt: aniDay('2024-03-01'),
      completedAt: aniDay('2024-03-20'),
    })
    .put(SECOND, { status: 'PAUSED', progress: 3 })
    .put(SPIRITED_THERE, {
      status: 'COMPLETED',
      progress: 1,
      score: 100,
      completedAt: aniDay('2023-05-06'),
    })
  await sync(2)
  expect(await history()).toEqual([
    ...Array.from({ length: 25 }, (_, n) => titan(1, n + 1)),
    titan(2, 1),
    titan(2, 2),
    titan(2, 3),
  ])
  expect(await seen(SPIRITED)).toBe(true)
  expect(await nota(SPIRITED)).toBe(10)
  expect(await states()).toContain('paused')
  expect(await summary()).toMatchObject({ titles: 3, waiting: [] })
  const list = fixture.docs.read(`connected-services/${person}/anilist.json`)
  for (const day of ['2024-03-01', '2024-03-20', '2023-05-06'])
    expect(list).toContain(day)
  expect(sent()).toEqual([])
})

test('she sees it again: all of it stays seen, and nothing of that time is touched', async () => {
  const { site, sync, history, sent, mark } = await aniListScene(useAnime())
  site.put(SECOND, {
    status: 'REPEATING',
    progress: 2,
    repeat: 1,
    notes: 'mine',
  })
  await sync()
  expect(await history()).toHaveLength(12)
  await mark([titan(2, 5)], '2026-11-20')
  await sync(2)
  expect(sent()).toEqual([])
  expect(site.of(SECOND)).toMatchObject({
    status: 'REPEATING',
    progress: 2,
    repeat: 1,
    notes: 'mine',
  })
})

test('an adult title is dropped before it is matched, kept or sent on', async () => {
  const kitsu = new FakeService({ id: 'kitsu', sinceCursor: false }).connect(
    person,
  )
  const { site, live, sync, summary, fixture, run } = await aniListScene(
    useAnime(),
    {
      others: [liveOf(kitsu)],
    },
  )
  site.put(ADULT, { status: 'COMPLETED', progress: 12, score: 90 })
  site.put(SECOND, { progress: 1 })
  await sync(2)
  expect(await summary()).toMatchObject({ titles: 1, waiting: [] })
  for (const path of fixture.docs.list(''))
    expect(fixture.docs.read(path)).not.toMatch(/Unspeakable|anilist:666/)
  expect(JSON.stringify(kitsu.written)).not.toContain('666')
  // Nor does anything go to one.
  const change: ServiceChange = {
    change: 'watched',
    title: {
      kind: 'episode',
      ids: { anilist: String(ADULT) },
      anime: true,
      number: 1,
    },
    at: null,
  }
  expect(await run(live.write(person, [change]))).toEqual({
    leftOut: [change],
  })
  expect(site.sent).toEqual([])
})

const broken = {
  'errors with HTTP 200 beside the data': () =>
    Response.json({
      data: {
        MediaListCollection: {
          hasNextChunk: false,
          user: { mediaListOptions: { scoreFormat: 'POINT_10' } },
          lists: [],
        },
      },
      errors: [{ message: 'Internal Server Error', status: 500 }],
    }),
  'errors with HTTP 200 and no data': () =>
    Response.json({ data: null, errors: [{ message: 'no', status: 400 }] }),
  'no list at all': () =>
    Response.json({ data: { MediaListCollection: null } }),
  'a null list': () =>
    Response.json({
      data: {
        MediaListCollection: {
          hasNextChunk: false,
          user: { mediaListOptions: { scoreFormat: 'POINT_10' } },
          lists: [null],
        },
      },
    }),
  'no word of whether there is more': () =>
    Response.json({
      data: {
        MediaListCollection: {
          hasNextChunk: null,
          user: { mediaListOptions: { scoreFormat: 'POINT_10' } },
          lists: [],
        },
      },
    }),
  'an answer cut short': () => new Response('{"data":{"MediaListColl'),
  'another refusal': () => aniError(400, 'Cannot query field'),
}

test.each(Object.entries(broken))(
  'an answer that is not whole takes nothing out: %s',
  async (_name, answer) => {
    const { site, sync, history, logins } = await aniListScene(useAnime())
    site.put(FIRST, { progress: 2 }).put(SPIRITED_THERE, {
      status: 'COMPLETED',
      progress: 1,
    })
    await sync(2)
    site.asked.length = 0
    site.answers.push(answer())
    await sync()
    expect(site.asked).toEqual(['MediaListCollection'])
    expect(await history()).toHaveLength(2)
    expect(logins.records.get(person)?.failure).toMatch(/^HTTP \d{3}/)
    await sync()
    expect(await history()).toHaveLength(2)
    expect(logins.records.get(person)?.failure).toBeNull()
    expect(site.sent).toEqual([])
  },
)

test('an entry that moves to a part already read is not taken for a removal', async () => {
  const { site, sync, history } = await aniListScene(useAnime())
  site.perChunk = 2
  for (const id of [FIRST, SECOND, ...THIRD]) site.put(id, { progress: 1 })
  await sync()
  expect(await history()).toHaveLength(4)
  // She takes the first one out between the two parts: the third entry moves
  // into the part that has already come.
  site.asked.length = 0
  site.answers.push(
    () => null,
    () => {
      site.remove(FIRST)
      return null
    },
  )
  await sync()
  expect(site.asked.length).toBeGreaterThan(2)
  expect(await history()).toEqual([titan(2, 1), titan(3, 1), titan(3, 13)])
})

// Sending

test('each part goes to its own entry, in its own numbers, with its own Nota', async () => {
  const { site, sync, mark, sent } = await aniListScene(useAnime())
  site
    .put(THIRD[0], { status: 'COMPLETED', progress: 12, score: 70 })
    .put(THIRD[1], { progress: 1, score: 90 })
  await sync(2)
  await mark([titan(3, 14), titan(3, 15), titan(1, 1)])
  await sync(3)
  expect(site.of(THIRD[0])).toMatchObject({ progress: 12, score: 70 })
  expect(site.of(THIRD[1])).toMatchObject({
    status: 'CURRENT',
    progress: 3,
    score: 90,
  })
  expect(site.of(FIRST)).toMatchObject({
    status: 'CURRENT',
    progress: 1,
    startedAt: aniDay('2026-11-19'),
  })
  expect(sent()).toHaveLength(2)
})

test('the Notas of parts that another service gives go to their own entries', async () => {
  const kitsu = new FakeService({
    id: 'kitsu',
    numbers: ['mal'],
    sinceCursor: false,
  })
  const { site, sync } = await aniListScene(useAnime(), {
    others: [liveOf(kitsu)],
  })
  const part = (mal: string) =>
    ({ kind: 'show', ids: { mal }, anime: true }) as const
  const at = '2026-11-10T10:00:00Z'
  kitsu.connect(
    person,
    ['35760', '38524'].flatMap((mal, i): ServiceChange[] => [
      { change: 'watched', title: { ...part(mal), number: 1 }, at },
      { change: 'rated', title: part(mal), rating: 6 + i, at },
    ]),
  )
  await sync(3)
  expect(site.of(THIRD[0])).toMatchObject({ progress: 1, score: 60 })
  expect(site.of(THIRD[1])).toMatchObject({ progress: 1, score: 70 })
  expect(site.of(FIRST)).toBeUndefined()
})

test('the last episode ends the entry, and the first one takes it out of Quero ver', async () => {
  const { site, sync, mark, history } = await aniListScene(useAnime())
  site
    .put(SECOND, { status: 'PLANNING' })
    .put(THIRD[1], { progress: 9, notes: 'mine', customLists: ['Best'] })
  await sync(2)
  await mark([titan(2, 1), titan(3, 22)])
  await sync(3)
  expect(site.of(SECOND)).toMatchObject({ status: 'CURRENT', progress: 1 })
  expect(site.of(THIRD[1])).toMatchObject({
    status: 'COMPLETED',
    progress: 10,
    completedAt: aniDay('2026-11-19'),
    notes: 'mine',
    customLists: ['Best'],
  })
  expect(await history()).toHaveLength(11)
  expect(site.sent).toHaveLength(2)
})

test('an episode after a gap waits in the Finder until the gap closes', async () => {
  const { site, sync, mark, history } = await aniListScene(useAnime())
  site.put(SECOND, { progress: 2 })
  await sync(2)
  await mark([titan(2, 5)])
  await sync(2)
  expect(site.of(SECOND)?.progress).toBe(2)
  expect(await history()).toHaveLength(3)
  await mark([titan(2, 3), titan(2, 4)])
  await sync(2)
  expect(site.of(SECOND)?.progress).toBe(5)
})

test('an episode unmarked here never takes progress of hers back there', async () => {
  const { site, sync, mark, unmark } = await aniListScene(useAnime())
  site.put(SECOND, { progress: 4 })
  await sync(2)
  await unmark([titan(2, 4)])
  await sync(3)
  expect(site.of(SECOND)?.progress).toBe(4)
  // Of what the Finder wrote it does, until she goes on there.
  await mark([titan(2, 4), titan(2, 5), titan(2, 6)])
  await sync(2)
  expect(site.of(SECOND)?.progress).toBe(6)
  await unmark([titan(2, 6)])
  await sync(2)
  expect(site.of(SECOND)?.progress).toBe(5)
  site.put(SECOND, { progress: 7 })
  await sync()
  await unmark([titan(2, 7)])
  await sync(2)
  expect(site.of(SECOND)?.progress).toBe(7)
})

test('progress she comes back to by herself is hers, though the Finder wrote it once', async () => {
  const { site, sync, mark, unmark } = await aniListScene(useAnime())
  site.put(SECOND, { progress: 1 })
  await sync(2)
  await mark([titan(2, 2), titan(2, 3)])
  await sync(2)
  expect(site.of(SECOND)?.progress).toBe(3)
  site.put(SECOND, { progress: 5 })
  await sync()
  site.put(SECOND, { progress: 3 })
  await sync()
  await unmark([titan(2, 3)])
  await sync(2)
  expect(site.of(SECOND)?.progress).toBe(3)
})

test('one she stopped seeing again stays seen whole, and keeps where she was', async () => {
  const { site, sync, mark, unmark, history, sent } =
    await aniListScene(useAnime())
  site.put(SECOND, { progress: 0 })
  await sync(2)
  await mark([titan(2, 1)])
  await sync(2)
  sent()
  site.put(SECOND, { status: 'PAUSED', progress: 1, repeat: 1 })
  await sync(2)
  expect(await history()).toHaveLength(12)
  await unmark([titan(2, 1)])
  await sync(2)
  expect(sent()).toEqual([])
  expect(site.of(SECOND)).toMatchObject({ status: 'PAUSED', progress: 1 })
})

test('a film she sees goes as finished on its day', async () => {
  const { site, sync, run, rate, seen } = await aniListScene(useAnime())
  await run(personSeen({ person, film: SPIRITED, watched: '2026-10-02' }))
  await rate(SPIRITED, 8)
  await sync(2)
  expect(site.of(SPIRITED_THERE)).toMatchObject({
    status: 'COMPLETED',
    progress: 1,
    score: 80,
    completedAt: aniDay('2026-10-02'),
  })
  expect(await seen(SPIRITED)).toBe(true)
  expect(site.sent).toHaveLength(1)
})

test('an entry leaves only when nothing of hers is in it', async () => {
  const { site, sync, run } = await aniListScene(useAnime())
  const film = SPIRITED
  // Only what the Finder put there, and then with her notes in it.
  for (const notes of [null, 'mine']) {
    await run(watchlistAdd({ person, film }))
    await sync(2)
    expect(site.of(SPIRITED_THERE)?.status).toBe('PLANNING')
    site.put(SPIRITED_THERE, { notes })
    await sync()
    await run(watchlistRemove({ person, film }))
    await sync(2)
    expect(site.of(SPIRITED_THERE)?.notes).toBe(notes ?? undefined)
  }
})

test('a title AniList refuses leaves the others written', async () => {
  const { site, sync, mark } = await aniListScene(useAnime())
  site.refuses.add(FIRST)
  await mark([titan(1, 1), titan(2, 1)])
  await sync(2)
  expect(site.of(FIRST)).toBeUndefined()
  expect(site.of(SECOND)).toMatchObject({ progress: 1 })
})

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
    for (let rating = 1; rating <= 10; rating++) {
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

test('a show the Finder finished there goes whole with the undo', async () => {
  const { site, sync, mark, undo } = await aniListScene(useAnime())
  await mark(Array.from({ length: 10 }, (_, n) => titan(3, 13 + n)))
  await sync(3)
  expect(site.of(THIRD[1])).toMatchObject({ status: 'COMPLETED', progress: 10 })
  await undo()
  await sync()
  expect(site.of(THIRD[1])).toBeUndefined()
})

// The connection

test('the access ends: nothing pending is lost, and the same account goes on', async () => {
  const { site, logins, sync, mark, run, rate } = await aniListScene(useAnime())
  site.put(SECOND, { progress: 1 })
  await sync(2)
  site.token = 'anilist_at_2'
  await sync()
  expect(logins.refused).toEqual(['anilist_at_1'])
  expect(logins.people.has(person)).toBe(false)
  await mark([titan(2, 2)])
  await rate(TITAN, 8)
  await sync()
  expect(site.of(SECOND)?.progress).toBe(1)
  logins.connect(person)
  await sync(2)
  expect(site.of(SECOND)?.progress).toBe(2)
  // Leaving takes out what was kept only for it.
  await run(forgetService({ person, service: 'anilist' }))
})

test('disconnecting leaves no file of AniList', async () => {
  const { site, sync, mark, run, fixture } = await aniListScene(useAnime())
  site.put(SECOND, { progress: 1 })
  await sync()
  await mark([titan(2, 2)])
  await sync()
  const files = () =>
    fixture.docs
      .list(`connected-services/${person}`)
      .filter((path) => path.includes('anilist'))
  expect(files()).toContain(`connected-services/${person}/anilist-before.json`)
  await run(forgetService({ person, service: 'anilist' }))
  expect(files()).toEqual([])
})

test('a refusal logs its kind, and nothing of her', async () => {
  const lines: string[] = []
  for (const level of ['log', 'warn', 'error', 'info'] as const)
    vi.spyOn(console, level).mockImplementation((...line) => {
      lines.push(line.join(' '))
    })
  const { site, sync, run } = await aniListScene(useAnime())
  site.put(SECOND, { progress: 1, notes: 'secret' })
  site.answers.push(
    aniError(400, 'secret of Titan 2 at https://anilist.co/anilist_at_1'),
  )
  await sync()
  site.answers.push(aniError(403, 'secret: temporarily disabled'))
  await run(syncService({ person, service: 'anilist', asked: true }))
  const all = lines.join('\n')
  expect(all).toContain('connected service anilist: read failed: HTTP 400')
  expect(all).toContain('connected service anilist: read failed: HTTP 403')
  expect(all).not.toMatch(/secret|Titan|anilist_at|https/)
})
