// What is hers on Kitsu while the Finder reads and writes there (#4200): a title that Kitsu keeps back, what she moves in the
// middle of a send, and the dates of an entry.
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, test, vi } from 'vite-plus/test'
import { setShowState, showStates } from '../../src/index.ts'
import type { KitsuSite } from '../sources/kitsu-site.ts'
import { NARUTO } from '../anime-shows.ts'
import { KITSU_NARUTO, useSync as sceneOf } from './kitsu-scene.ts'
import { person } from './two-services.ts'

const OLD = '2015-03-04T12:00:00.000Z'
const OTHER = 99

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

/** With Kitsu's clock near ours: what she did there before is not newer than
 * what comes next here. */
const syncScene = async (second = false) => {
  const scene = await sceneOf(second)
  const site: KitsuSite = scene.site
  site.runUntil(Date.now() - 30_000)
  return scene
}

const title = { kind: 'show', ids: { imdb: NARUTO } } as const

/** Her Naruto on both, and another entry whose loss makes Kitsu's whole list
 * be read. */
const bothScene = async (hidesAdult = false) => {
  const scene = await syncScene(true)
  scene.site.hidesAdult = hidesAdult
  const { site, simkl, sync, mark, rate } = scene
  site.knows({ id: OTHER, title: 'Other', episodes: 9 })
  site.put(OTHER, { progress: 1 })
  await mark([1, 2, 3])
  await rate(9)
  await sync(3)
  expect(site.of(KITSU_NARUTO)).toMatchObject({ progress: 3, ratingTwenty: 18 })
  return {
    ...scene,
    /** Kitsu says by now that it is adult. */
    reclassify: () => {
      site.anime.get(KITSU_NARUTO)!.ageRating = 'R18'
    },
    /** Something else leaves, and her whole list is read. */
    readAll: async () => {
      site.runUntil(Date.now() + 1000)
      site.remove(OTHER)
      await sync(3)
    },
    onSimkl: () =>
      simkl
        .list(person)
        .map(({ change, title: { number } }) =>
          change === 'watched' ? number : change,
        ),
  }
}

describe.each([
  ['tells', false],
  ['hides', true],
])('on an account that %s adult titles', (_, hides) => {
  test('a title that turns adult there leaves neither the Finder nor Simkl', async () => {
    const { site, reclassify, readAll, here, rating, onSimkl, summary } =
      await bothScene(hides)
    const before = { ...site.of(KITSU_NARUTO)! }
    const simkl = onSimkl()
    expect(simkl).toEqual(expect.arrayContaining([1, 2, 3, 'rated']))
    reclassify()
    await readAll()
    expect(await here()).toEqual([1, 2, 3])
    expect(await rating()).toEqual([9])
    expect(onSimkl()).toEqual(simkl)
    expect(site.of(KITSU_NARUTO)).toEqual(before)
    expect(await summary()).toMatchObject({ stopped: null, titles: 1 })
  })

  test('nothing goes to it there, and what she does here still reaches Simkl', async () => {
    const { site, reclassify, readAll, sync, mark, unmark, onSimkl } =
      await bothScene(hides)
    reclassify()
    await readAll()
    site.written.length = 0
    await mark([4])
    await sync(2)
    await unmark([3, 4])
    await sync(2)
    expect(site.written).toEqual([])
    expect(site.of(KITSU_NARUTO)!.progress).toBe(3)
    expect(onSimkl()).toEqual(expect.arrayContaining([1, 2]))
    expect(onSimkl()).not.toContain(3)
  })

  test('one sent just before it turned adult is not taken for a removal', async () => {
    const { site, reclassify, sync, mark, here, onSimkl } =
      await bothScene(hides)
    await mark([4])
    await sync()
    expect(site.of(KITSU_NARUTO)!.progress).toBe(4)
    reclassify()
    site.runUntil(Date.now() + 1000)
    site.remove(OTHER)
    await sync(2)
    expect(await here()).toEqual([1, 2, 3, 4])
    expect(onSimkl()).toContain(4)
  })

  test('an undo says that it stayed', async () => {
    const { site, reclassify, readAll, undo } = await bothScene(hides)
    reclassify()
    await readAll()
    const before = { ...site.of(KITSU_NARUTO)! }
    const answer = await undo()
    expect(answer).toMatchObject({ status: 'undone', undone: 0 })
    expect((answer as { left: number }).left).toBeGreaterThan(0)
    expect(site.of(KITSU_NARUTO)).toEqual(before)
  })

  test('and it is read again once it is not adult', async () => {
    const { site, reclassify, readAll, sync, here } = await bothScene(hides)
    reclassify()
    await readAll()
    site.anime.get(KITSU_NARUTO)!.ageRating = 'PG'
    site.runUntil(Date.now() + 1000)
    site.put(KITSU_NARUTO, { progress: 4 })
    await sync(2)
    expect(await here()).toEqual([1, 2, 3, 4])
  })

  test('and the score she has there is still hers once it is back', async () => {
    const { site, reclassify, readAll, sync, rating } = await bothScene(hides)
    site.runUntil(Date.now() + 1000)
    site.put(KITSU_NARUTO, { ratingTwenty: 15 })
    await sync(2)
    reclassify()
    await readAll()
    expect(await rating()).toEqual([8])
    site.anime.get(KITSU_NARUTO)!.ageRating = 'PG'
    await sync(3)
    expect(site.of(KITSU_NARUTO)).toMatchObject({
      progress: 3,
      ratingTwenty: 15,
    })
    expect(await rating()).toEqual([8])
  })
})

test('one she takes out leaves, on an account that hides the adult ones', async () => {
  const { site, sync, here, onSimkl } = await bothScene(true)
  site.runUntil(Date.now() + 1000)
  site.remove(KITSU_NARUTO)
  await sync(3)
  expect(await here()).toEqual([])
  expect(onSimkl().filter((one) => typeof one === 'number')).toEqual([])
})

test('nothing leaves while Kitsu does not say which titles it hides', async () => {
  const { site, sync, here, summary } = await bothScene(true)
  site.runUntil(Date.now() + 1000)
  site.remove(KITSU_NARUTO)
  site.refusesAnime = true
  await sync(2)
  expect(await here()).toEqual([1, 2, 3])
  expect(await summary()).toMatchObject({ stopped: null })
  site.refusesAnime = false
  await sync(2)
  expect(await here()).toEqual([])
})

test('one that IMDb lists as adult by now stays too, whichever service tells it', async () => {
  const { scene, site, simkl, sync, here, rating, onSimkl } = await bothScene()
  {
    using db = new DatabaseSync(scene.fixture.database)
    db.prepare(
      "INSERT INTO adultos VALUES ('adulto:1', ?, 'IMDb', '2026-11-01')",
    ).run(NARUTO)
  }
  const before = onSimkl()
  const there = { ...site.of(KITSU_NARUTO)! }
  simkl.does(person, {
    change: 'state',
    title,
    state: 'watching',
    at: new Date(Date.now() + 1000).toISOString(),
  })
  site.runUntil(Date.now() + 1000)
  site.put(KITSU_NARUTO, { notes: 'x' })
  await sync(3)
  expect(await here()).toEqual([1, 2, 3])
  expect(await rating()).toEqual([9])
  expect(onSimkl()).toEqual(expect.arrayContaining(before))
  expect(site.of(KITSU_NARUTO)).toMatchObject({
    progress: there.progress,
    ratingTwenty: there.ratingTwenty,
  })
})

test('what she changes right before each request of a send stays', async () => {
  const hers = { progress: 3, status: 'dropped', ratingTwenty: 5 } as const
  let requests = 0
  // The first run is only to know how many there are.
  for (let at = 0; at <= requests; at++) {
    const { site, sync, mark, rate, here, run } = await syncScene()
    site.put(KITSU_NARUTO, { progress: 1, ratingTwenty: 15 })
    await sync()
    await mark([2])
    await rate(9)
    site.runUntil(Date.now() + 1000)
    let asked = 0
    let over = false
    site.onRequest = (method) => {
      asked += 1
      if (asked !== at) return
      // By the time of the save itself nobody can know.
      over = method !== 'GET'
      site.put(KITSU_NARUTO, hers)
    }
    await sync()
    if (at === 0) requests = asked
    if (at === 0 || over) continue
    expect(site.of(KITSU_NARUTO)).toMatchObject(hers)
    // And the Finder learns of it.
    await sync(2)
    expect(await here()).toEqual([1, 2, 3])
    expect(JSON.stringify(await run(showStates({ person })))).toContain('left')
    expect(site.of(KITSU_NARUTO)).toMatchObject(hers)
  }
  expect(requests).toBeGreaterThan(3)
})

test('a removal here takes nothing out of an entry she moved meanwhile, not even one of its things', async () => {
  for (const [hers, stays] of [
    [
      { progress: 4, status: 'completed' },
      { progress: 4, ratingTwenty: 6 },
    ],
    [{ status: 'dropped' }, { progress: 3, ratingTwenty: 6 }],
    // Her score is hers, and the count did not move.
    [{ ratingTwenty: 11 }, { progress: 2, ratingTwenty: 11 }],
  ] as const) {
    const { site, sync, unmark, rate } = await syncScene()
    site.put(KITSU_NARUTO, { progress: 3, ratingTwenty: 16 })
    await sync()
    await unmark([3])
    await rate(3)
    let looked = 0
    site.onRequest = (method, path) => {
      if (method === 'GET' && path.includes('animeId') && ++looked === 2)
        site.put(KITSU_NARUTO, hers)
    }
    await sync()
    expect(site.of(KITSU_NARUTO)).toMatchObject({ ...hers, ...stays })
  }
})

test('an entry she took out meanwhile does not come back with a Nota alone', async () => {
  const { site, sync, rate } = await syncScene()
  site.put(KITSU_NARUTO, { progress: 2 })
  await sync()
  await rate(8)
  let looked = 0
  site.onRequest = (method, path) => {
    if (method === 'GET' && path.includes('animeId') && ++looked === 2)
      site.remove(KITSU_NARUTO)
  }
  await sync()
  expect(site.of(KITSU_NARUTO)).toBeUndefined()
})

test('an episode she took out here before Kitsu ever had it, and puts there with no day, is hers', async () => {
  const { site, sync, mark, unmark, here } = await syncScene()
  site.put(KITSU_NARUTO, { progress: 2 })
  await sync()
  // Kitsu has no place for it while the third is missing.
  await mark([4])
  await sync(2)
  await unmark([4])
  await sync(2)
  expect(site.of(KITSU_NARUTO)!.progress).toBe(2)
  site.runUntil(Date.now() + 1000)
  site.put(KITSU_NARUTO, { progress: 4, status: 'dropped' })
  await sync(3)
  expect(site.of(KITSU_NARUTO)).toMatchObject({
    progress: 4,
    status: 'dropped',
  })
  expect(await here()).toEqual([1, 2, 3, 4])
})

test('what she takes out there leaves the Finder, though the clock of Kitsu is ahead', async () => {
  const { site, sync, here } = await syncScene()
  site.runUntil(Date.now() + 30_000)
  site.put(KITSU_NARUTO, { progress: 2 })
  await sync(2)
  expect(await here()).toEqual([1, 2])
  site.remove(KITSU_NARUTO)
  await sync(3)
  expect(await here()).toEqual([])
  expect(site.of(KITSU_NARUTO)).toBeUndefined()
})

test('undo gives an entry back every date it had', async () => {
  for (const dates of [
    { startedAt: OLD, finishedAt: OLD, progressedAt: OLD },
    { startedAt: null, finishedAt: null, progressedAt: OLD },
  ]) {
    const { site, sync, mark, undo } = await syncScene()
    site.put(KITSU_NARUTO, { progress: 2, status: 'on_hold', ...dates })
    await sync()
    await mark([3], '2026-10-02')
    await sync(2)
    await mark([4], '2026-10-04')
    await sync(2)
    expect(site.of(KITSU_NARUTO)!.progress).toBe(4)
    expect(await undo()).toMatchObject({ status: 'undone', left: 0 })
    expect(site.of(KITSU_NARUTO)).toMatchObject({
      progress: 2,
      status: 'on_hold',
      ...dates,
    })
  }
})

test('undo gives back the dates when the episode is already as it was', async () => {
  const { site, sync, mark, unmark, undo } = await syncScene()
  site.put(KITSU_NARUTO, { progress: 2, progressedAt: OLD })
  await sync()
  await unmark([2])
  await sync(2)
  await mark([2], '2026-11-19')
  await sync(2)
  expect(site.of(KITSU_NARUTO)!.progressedAt).toContain('2026-11-19')
  expect(await undo()).toMatchObject({ status: 'undone', left: 0 })
  expect(site.of(KITSU_NARUTO)).toMatchObject({
    progress: 2,
    progressedAt: OLD,
    startedAt: null,
    finishedAt: null,
  })
})

test('undo takes the last one out of an entry that had an end already', async () => {
  const { site, sync, mark, undo } = await syncScene()
  const was = { progress: 3, startedAt: null, finishedAt: OLD }
  site.put(KITSU_NARUTO, was)
  await sync()
  await mark([4])
  await sync(2)
  expect(site.of(KITSU_NARUTO)!.progress).toBe(4)
  expect(await undo()).toMatchObject({ status: 'undone', left: 0 })
  expect(site.of(KITSU_NARUTO)).toMatchObject({ ...was, status: 'current' })
})

test('undo takes out the last one of an entry that was paused after it', async () => {
  const { site, sync, mark, undo, run } = await syncScene()
  site.put(KITSU_NARUTO, { progress: 3 })
  await sync()
  await mark([4])
  await sync(2)
  await run(setShowState({ person, show: NARUTO, state: 'paused' }))
  await sync(2)
  expect(site.of(KITSU_NARUTO)!.status).toBe('on_hold')
  expect(await undo()).toMatchObject({ status: 'undone', left: 0 })
  expect(site.of(KITSU_NARUTO)).toMatchObject({
    progress: 3,
    status: 'current',
  })
})

test('and of one she had dropped, which the Finder finished and then paused', async () => {
  const { site, sync, mark, undo, run } = await syncScene()
  const hers = { progress: 3, status: 'dropped' } as const
  site.put(KITSU_NARUTO, hers)
  await sync(2)
  await run(setShowState({ person, show: NARUTO, state: null }))
  await mark([4])
  await sync(2)
  expect(site.of(KITSU_NARUTO)!.status).toBe('completed')
  await run(setShowState({ person, show: NARUTO, state: 'paused' }))
  await sync(2)
  expect(site.of(KITSU_NARUTO)!.status).toBe('on_hold')
  expect(await undo()).toMatchObject({ status: 'undone', left: 0 })
  expect(site.of(KITSU_NARUTO)).toMatchObject(hers)
})

test('undo gives an episode back to one she dropped, and it stays so', async () => {
  const { site, sync, unmark, undo } = await syncScene()
  site.put(KITSU_NARUTO, { progress: 2, status: 'dropped' })
  await sync()
  await unmark([2])
  await sync(2)
  expect(site.of(KITSU_NARUTO)!.progress).toBe(1)
  await undo()
  expect(site.of(KITSU_NARUTO)).toMatchObject({
    progress: 2,
    status: 'dropped',
  })
})

test.each(['dropped', 'on_hold'] as const)(
  'nor is one finished that she had as %s with all of its episodes',
  async (status) => {
    const { site, sync, unmark, undo } = await syncScene()
    site.put(KITSU_NARUTO, { progress: 4, status })
    await sync(2)
    await unmark([4])
    await sync(2)
    expect(site.of(KITSU_NARUTO)).toMatchObject({ progress: 3, status })
    expect(await undo()).toMatchObject({ status: 'undone', left: 0 })
    expect(site.of(KITSU_NARUTO)).toMatchObject({ progress: 4, status })
  },
)

test('but the dates she gave it since', async () => {
  const { site, sync, mark, undo } = await syncScene()
  site.put(KITSU_NARUTO, { progress: 2, progressedAt: OLD })
  await sync()
  await mark([3, 4])
  await sync(2)
  expect(site.of(KITSU_NARUTO)!.status).toBe('completed')
  site.put(KITSU_NARUTO, { startedAt: '2014-01-02T12:00:00.000Z' })
  await undo()
  expect(site.of(KITSU_NARUTO)).toMatchObject({
    progress: 2,
    progressedAt: OLD,
    finishedAt: null,
    startedAt: '2014-01-02T12:00:00.000Z',
  })
})

test.each([
  ['a day', '2026-10-02'],
  ['no day', undefined],
])(
  'the end the Finder wrote with %s leaves with its episode, and dates no other one',
  async (_, day) => {
    const { site, sync, mark, unmark } = await syncScene()
    site.put(KITSU_NARUTO, { progress: 3, progressedAt: OLD })
    await sync()
    await mark([4], day)
    await sync(2)
    expect(site.of(KITSU_NARUTO)).toMatchObject({
      status: 'completed',
      finishedAt: expect.any(String),
    })
    await unmark([4])
    await sync(2)
    expect(site.of(KITSU_NARUTO)).toMatchObject({
      progress: 3,
      status: 'current',
      finishedAt: null,
      progressedAt: null,
    })
    await mark([4], '2026-11-19')
    await sync(2)
    expect(site.of(KITSU_NARUTO)!.finishedAt).toContain('2026-11-19')
  },
)

test('one she paused with all of its episodes gets no end from the Finder', async () => {
  const { site, sync, mark, unmark, run } = await syncScene()
  site.put(KITSU_NARUTO, { progress: 3 })
  await sync()
  await run(setShowState({ person, show: NARUTO, state: 'paused' }))
  await sync(2)
  await mark([4])
  await sync(2)
  expect(site.of(KITSU_NARUTO)).toMatchObject({
    progress: 4,
    status: 'on_hold',
    finishedAt: null,
  })
  await unmark([4])
  await sync(2)
  expect(site.of(KITSU_NARUTO)).toMatchObject({ progress: 3, finishedAt: null })
})

test('and the end she wrote stays', async () => {
  const { site, sync, mark, unmark } = await syncScene()
  site.put(KITSU_NARUTO, { progress: 3, finishedAt: OLD })
  await sync()
  await mark([4])
  await sync(2)
  await unmark([4])
  await sync(2)
  expect(site.of(KITSU_NARUTO)).toMatchObject({ progress: 3, finishedAt: OLD })
})

test('one that leaves the Catálogo stays on both services', async () => {
  const { scene, site, sync, onSimkl } = await bothScene()
  const before = onSimkl()
  const there = { ...site.of(KITSU_NARUTO)! }
  {
    using db = new DatabaseSync(scene.fixture.database)
    db.exec('PRAGMA foreign_keys = OFF')
    db.prepare('DELETE FROM filmes WHERE id = ?').run(NARUTO)
  }
  await sync(3)
  expect(onSimkl()).toEqual(before)
  expect(site.of(KITSU_NARUTO)).toEqual(there)
})

test('an entry stays there with no episode, though its state had moved here', async () => {
  const { site, sync, unmark, run, here } = await syncScene()
  site.put(KITSU_NARUTO, { progress: 1 })
  await sync()
  for (const state of ['paused', null] as const) {
    await run(setShowState({ person, show: NARUTO, state }))
    await sync(2)
  }
  await unmark([1])
  await sync(3)
  expect(await here()).toEqual([])
  expect(site.of(KITSU_NARUTO)).toMatchObject({
    progress: 0,
    status: 'current',
  })
})

test('one that waits to go is not told as one that stays there', async () => {
  const { site, sync, unmark, summary, run } = await syncScene(true)
  site.put(KITSU_NARUTO, { progress: 3 })
  await sync(2)
  await unmark([3])
  // Simkl goes on, and Kitsu does not answer.
  site.answers.push(new Response('{}', { status: 403 }))
  await sync()
  expect((await summary()).counted).toBe(0)
  await run(setShowState({ person, show: NARUTO, state: null }))
  await sync(2)
  expect(site.of(KITSU_NARUTO)!.progress).toBe(2)
  await unmark([1])
  await sync(2)
  expect((await summary()).counted).toBe(1)
})

test('the Nota she gave here stays as she connects, and hers there comes back', async () => {
  const { site, sync, rate, rating, undo } = await syncScene()
  await rate(9)
  // Kitsu dates it by the last save, which was only of an episode.
  site.runUntil(Date.now() + 60_000)
  site.put(KITSU_NARUTO, { progress: 1, ratingTwenty: 7 })
  await sync(3)
  expect(await rating()).toEqual([9])
  expect(site.of(KITSU_NARUTO)!.ratingTwenty).toBe(18)
  expect(await undo()).toMatchObject({ status: 'undone', left: 0 })
  expect(site.of(KITSU_NARUTO)!.ratingTwenty).toBe(7)
  expect(await rating()).toEqual([9])
})

test.each(['she disconnects Simkl', 'the process ends'])(
  'and it stays when %s just after the first read is kept',
  async (cut) => {
    const { site, simkl, logins, sync, rate, rating, restart } =
      await syncScene(true)
    await rate(9)
    site.runUntil(Date.now() + 60_000)
    site.put(KITSU_NARUTO, { progress: 1, ratingTwenty: 7 })
    const { lastSync } = logins.connection
    const ended: Promise<void>[] = []
    const cuts = vi
      .spyOn(logins.connection, 'lastSync')
      .mockImplementation(async (...asked) => {
        if (
          logins.records.get(person)?.syncedAt != null &&
          ended.length === 0
        ) {
          if (cut === 'the process ends') {
            ended.push(restart())
            return new Promise(() => {})
          }
          simkl.disconnect(person)
          ended.push(Promise.resolve())
        }
        return lastSync!(...asked)
      })
    await sync().catch(() => {})
    expect(ended).toHaveLength(1)
    await Promise.all(ended)
    cuts.mockRestore()
    expect(site.written).toEqual([])
    await sync(3)
    expect(await rating()).toEqual([9])
    expect(site.of(KITSU_NARUTO)!.ratingTwenty).toBe(18)
  },
)

test('undo makes again a planned show that the Finder took out, as it was', async () => {
  const { site, simkl, sync, undo } = await syncScene(true)
  const hers = {
    status: 'planned',
    progress: 0,
    ratingTwenty: 15,
    startedAt: OLD,
    finishedAt: '2015-04-04T12:00:00.000Z',
    progressedAt: '2015-03-05T12:00:00.000Z',
  } as const
  site.put(KITSU_NARUTO, hers)
  await sync(2)
  simkl.does(person, { change: 'unlisted', title })
  await sync(3)
  expect(site.of(KITSU_NARUTO)).toBeUndefined()
  expect(await undo()).toMatchObject({ status: 'undone', left: 0 })
  expect(site.of(KITSU_NARUTO)).toMatchObject(hers)
})

test('an undo asks once more about one it took out that Kitsu does not show', async () => {
  const { site, simkl, sync, undo } = await syncScene(true)
  site.hidesAdult = true
  site.put(KITSU_NARUTO, { status: 'planned', ratingTwenty: 15 })
  await sync(2)
  simkl.does(person, { change: 'unlisted', title })
  await sync(3)
  expect(site.of(KITSU_NARUTO)).toBeUndefined()
  const about = site.anime.get(KITSU_NARUTO)!
  about.ageRating = 'R18'
  expect(await undo()).toEqual({ status: 'running' })
  about.ageRating = 'PG'
  await sync()
  expect(site.of(KITSU_NARUTO)).toMatchObject({
    status: 'planned',
    ratingTwenty: 15,
  })
})

test('and when it still does not, it is told as one that stayed', async () => {
  const { site, simkl, sync, undo, summary } = await syncScene(true)
  site.hidesAdult = true
  site.put(KITSU_NARUTO, { status: 'planned', ratingTwenty: 15 })
  await sync(2)
  simkl.does(person, { change: 'unlisted', title })
  await sync(3)
  site.anime.get(KITSU_NARUTO)!.ageRating = 'R18'
  expect(await undo()).toEqual({ status: 'running' })
  await sync()
  expect(await undo()).toEqual({ status: 'nothing' })
  expect(await summary()).toMatchObject({ stopped: null })
})

test('from then on another score there is an edit of hers, and another episode is none', async () => {
  const { site, sync, rate, rating } = await syncScene()
  await rate(9)
  site.put(KITSU_NARUTO, { progress: 1, ratingTwenty: 7 })
  await sync(3)
  site.runUntil(Date.now() + 60_000)
  site.put(KITSU_NARUTO, { progress: 2 })
  await sync(2)
  expect(await rating()).toEqual([9])
  site.put(KITSU_NARUTO, { ratingTwenty: 6 })
  await sync(2)
  expect(await rating()).toEqual([3])
})

test('and so is the first score of one that she had there with none', async () => {
  const { site, simkl, sync, rating } = await syncScene(true)
  site.put(KITSU_NARUTO, { progress: 1 })
  await sync(2)
  const at = new Date(Date.now() - 1000).toISOString()
  simkl.does(person, { change: 'rated', title, rating: 9, at })
  site.runUntil(Date.now() + 1000)
  site.put(KITSU_NARUTO, { ratingTwenty: 14 })
  await sync(2)
  expect(await rating()).toEqual([7])
  expect(site.of(KITSU_NARUTO)!.ratingTwenty).toBe(14)
})

test('one that was adult as she connected gets what she does here once it is not', async () => {
  const { site, sync, mark, here } = await syncScene()
  site.anime.get(KITSU_NARUTO)!.ageRating = 'R18'
  site.put(KITSU_NARUTO, { progress: 1 })
  await mark([1, 2])
  await sync(3)
  expect(site.of(KITSU_NARUTO)!.progress).toBe(1)
  // Her entry is as it was, and no list of changes has it.
  site.anime.get(KITSU_NARUTO)!.ageRating = 'PG'
  await sync(4)
  expect(site.of(KITSU_NARUTO)!.progress).toBe(2)
  expect(await here()).toEqual([1, 2])
})

test('what she took out here before IMDb had it as adult still leaves the service', async () => {
  const { scene, simkl, sync, unmark, onSimkl } = await bothScene()
  await unmark([3])
  {
    using db = new DatabaseSync(scene.fixture.database)
    db.prepare(
      "INSERT INTO adultos VALUES ('adulto:1', ?, 'IMDb', '2026-11-01')",
    ).run(NARUTO)
  }
  simkl.does(person, {
    change: 'state',
    title,
    state: 'watching',
    at: new Date(Date.now() + 1000).toISOString(),
  })
  // At once: Trakt tells its whole list each time, and would hold it for ever.
  await sync()
  expect(onSimkl()).not.toContain(3)
  expect(onSimkl()).toEqual(expect.arrayContaining([1, 2]))
})
