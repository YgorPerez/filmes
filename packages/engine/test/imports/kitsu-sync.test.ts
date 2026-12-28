// Her Kitsu through the whole sync (#4200), by its API in memory (`sources/kitsu-site.ts`): alone, with an imported file, and
// with a second service. `kitsu-safety.test.ts` has the random sequences.
import { afterEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  importAnimeFile,
  kitsuService,
  makeEngine,
  markEpisodes,
  serviceSummary,
  setShowState,
  showStates,
  syncServices,
  unmarkEpisodes,
} from '../../src/index.ts'
import {
  episodeId,
  NARUTO,
  TITAN,
  TITAN_SEASONS,
  useAnime,
} from '../anime-shows.ts'
import { KitsuLogins, onNetwork } from '../sources/kitsu-logins.ts'
import { KitsuSite, refusal } from '../sources/kitsu-site.ts'
import { KITSU_NARUTO, useSync } from './kitsu-scene.ts'
import { ok, person } from './two-services.ts'

const DAY = '2026-10-10T12:00:00.000Z'

afterEach(() => vi.unstubAllGlobals())

test('progress, score and state come from Kitsu, and what she does here goes there', async () => {
  const { site, sync, mark, here, rating, rate, run } = await useSync()
  site.put(KITSU_NARUTO, { progress: 2, ratingTwenty: 15, notes: 'n' })
  await sync()
  expect(await here()).toEqual([1, 2])
  expect(await rating()).toEqual([8])
  await sync()
  // The same 8 here: her 7.5 there stays.
  expect(site.written).toEqual([])
  await mark([3])
  await sync()
  expect(site.of(KITSU_NARUTO)).toMatchObject({ progress: 3, ratingTwenty: 15 })
  await rate(3)
  await run(setShowState({ person, show: NARUTO, state: 'paused' }))
  await sync()
  expect(site.of(KITSU_NARUTO)).toMatchObject({
    progress: 3,
    ratingTwenty: 6,
    status: 'on_hold',
    notes: 'n',
  })
  site.runUntil(Date.now() + 1000)
  site.put(KITSU_NARUTO, { status: 'dropped' })
  await sync()
  expect(JSON.stringify(await run(showStates({ person })))).toContain('left')
})

test('with nothing new, one question is all it takes', async () => {
  const { site, sync, mark } = await useSync()
  site.put(KITSU_NARUTO, { progress: 1 })
  await mark([2])
  await sync(3)
  const sent = site.written.length
  site.asked.length = 0
  await sync()
  expect(site.asked).toHaveLength(1)
  expect(site.written).toHaveLength(sent)
})

test('the last episode unmarked here leaves the count of Kitsu, and nothing else of the entry', async () => {
  const { site, sync, unmark, here, summary } = await useSync()
  const hers = { notes: 'n', ratingTwenty: 15, startedAt: DAY, private: true }
  site.put(KITSU_NARUTO, { progress: 3, progressedAt: DAY, ...hers })
  await sync()
  await unmark([3])
  await sync(3)
  expect(await here()).toEqual([1, 2])
  expect(site.of(KITSU_NARUTO)).toMatchObject({
    progress: 2,
    progressedAt: DAY,
    ...hers,
  })
  await unmark([1, 2])
  await sync(3)
  expect(await here()).toEqual([])
  expect(site.of(KITSU_NARUTO)).toMatchObject({ progress: 0, ...hers })
  expect(await summary()).toMatchObject({ counted: 0, stopped: null })
})

test('what she watched there meanwhile is not taken out', async () => {
  for (const progress of [1, 4]) {
    const { site, sync, unmark } = await useSync()
    site.put(KITSU_NARUTO, { progress: 3 })
    await sync()
    await unmark([2, 3])
    // Right before the question that comes before the write.
    site.before.push(
      () => {},
      () => {},
      () => site.put(KITSU_NARUTO, { progress }),
    )
    await sync()
    expect(site.of(KITSU_NARUTO)!.progress).toBe(progress)
  }
})

test('one unmarked in the middle stays in the count of Kitsu, is told, and does not come back', async () => {
  const { site, sync, unmark, here, summary } = await useSync()
  site.put(KITSU_NARUTO, { progress: 3, ratingTwenty: 16 })
  await sync()
  await unmark([2])
  await sync(3)
  expect(await here()).toEqual([1, 3])
  expect(site.of(KITSU_NARUTO)!.progress).toBe(3)
  expect((await summary()).counted).toBe(1)
  // Another thing of the entry moves, and it is no new viewing.
  site.runUntil(Date.now() + 1000)
  site.put(KITSU_NARUTO, { ratingTwenty: 18 })
  await sync(2)
  expect(await here()).toEqual([1, 3])
  // With the ones after it out too, it goes.
  await unmark([3])
  await sync(2)
  expect(site.of(KITSU_NARUTO)!.progress).toBe(1)
  expect((await summary()).counted).toBe(0)
})

test('a Nota put back there by an undo is no new one when an episode moves its entry', async () => {
  const { site, sync, rate, rating, undo } = await useSync()
  site.put(KITSU_NARUTO, { progress: 1, ratingTwenty: 16 })
  await sync()
  await rate(3)
  await sync()
  expect(site.of(KITSU_NARUTO)!.ratingTwenty).toBe(6)
  // Undone there, hers is back, and the Finder keeps its own.
  await undo()
  expect(site.of(KITSU_NARUTO)!.ratingTwenty).toBe(16)
  site.runUntil(Date.now() + 1000)
  site.put(KITSU_NARUTO, { progress: 2 })
  await sync(2)
  expect(await rating()).toEqual([3])
  expect(site.of(KITSU_NARUTO)!.ratingTwenty).toBe(16)
})

test('an episode of an imported file, taken out and watched again on Kitsu, comes back', async () => {
  const { site, sync, unmark, here, run } = await useSync()
  await run(
    importAnimeFile({
      person,
      content: Buffer.from(
        `<?xml version="1.0"?><myanimelist><myinfo><user_export_type>1</user_export_type></myinfo>
<anime><series_animedb_id>20</series_animedb_id><my_status>Watching</my_status><my_watched_episodes>2</my_watched_episodes></anime></myanimelist>`,
      ),
    }),
  )
  expect(await here()).toEqual([1, 2])
  site.put(KITSU_NARUTO, { progress: 2 })
  await sync(2)
  await unmark([2])
  await sync()
  // The count goes down there by her own hand, and both agree.
  site.put(KITSU_NARUTO, { progress: 1 })
  await sync(2)
  expect(await here()).toEqual([1])
  site.runUntil(Date.now() + 1000)
  site.put(KITSU_NARUTO, { progress: 2 })
  await sync(2)
  expect(await here()).toEqual([1, 2])
})

test.each([
  ['current', 1],
  ['planned', 0],
  ['on_hold', 2],
  ['dropped', 1],
] as const)(
  'undo gives a %s entry its episodes, state and own score back',
  async (status, progress) => {
    const { site, sync, mark, rate, undo, here } = await useSync()
    const hers = { status, progress, ratingTwenty: 15, notes: 'n' }
    site.put(KITSU_NARUTO, hers)
    await sync()
    await mark([1, 2, 3])
    await rate(3)
    await sync(2)
    // Another day, all that is left: it is finished there.
    vi.setSystemTime(Date.now() + 86_400_000)
    site.runUntil(Date.now())
    await mark([4])
    await sync(2)
    expect(site.of(KITSU_NARUTO)).toMatchObject({
      progress: 4,
      ratingTwenty: 6,
      // What she stopped stays so, here and there.
      status:
        status === 'on_hold' || status === 'dropped' ? status : 'completed',
    })
    expect(await undo()).toMatchObject({ status: 'undone', left: 0 })
    expect(site.of(KITSU_NARUTO)).toMatchObject(hers)
    await sync(2)
    expect(site.of(KITSU_NARUTO)).toMatchObject(hers)
    expect(await here()).toEqual([1, 2, 3, 4])
  },
)

test('undo gives back the episodes the Finder took out', async () => {
  const { site, sync, unmark, undo } = await useSync()
  site.put(KITSU_NARUTO, { progress: 4, status: 'completed' })
  await sync()
  await unmark([3, 4])
  await sync(2)
  expect(site.of(KITSU_NARUTO)).toMatchObject({
    progress: 2,
    status: 'current',
  })
  expect(await undo()).toMatchObject({ status: 'undone', left: 0 })
  expect(site.of(KITSU_NARUTO)).toMatchObject({
    progress: 4,
    status: 'completed',
  })
})

test('undo leaves the count she moved since, and says how much stayed', async () => {
  for (const progress of [2, 4]) {
    const { site, sync, mark, rate, undo } = await useSync()
    site.put(KITSU_NARUTO, { progress: 1, ratingTwenty: 15 })
    await sync()
    await mark([2, 3])
    await rate(3)
    await sync(2)
    site.runUntil(Date.now() + 1000)
    site.put(KITSU_NARUTO, { progress })
    const answer = await undo()
    expect(site.of(KITSU_NARUTO)).toMatchObject({ progress, ratingTwenty: 15 })
    expect(answer).toMatchObject({ status: 'undone' })
    expect((answer as { left: number }).left).toBeGreaterThan(0)
  }
})

test('undo leaves a paused entry she took an episode out of, though no day tells it', async () => {
  const { site, sync, mark, undo, summary } = await useSync()
  site.put(KITSU_NARUTO, { progress: 1, status: 'on_hold' })
  await sync()
  await mark([2, 3])
  await sync(2)
  expect(site.of(KITSU_NARUTO)).toMatchObject({
    progress: 3,
    status: 'on_hold',
  })
  site.runUntil(Date.now() + 1000)
  site.put(KITSU_NARUTO, { progress: 2 })
  expect(await undo()).toMatchObject({ status: 'undone', left: 1 })
  expect(site.of(KITSU_NARUTO)).toMatchObject({
    progress: 2,
    status: 'on_hold',
  })
  // The page may have answered by then: it reads so later.
  const last = async () => (await summary()).undo
  expect(await last()).toMatchObject({ changes: 0, stayed: 1, running: false })
  expect(await undo()).toEqual({ status: 'nothing' })
  // The next send is a new one, and may be undone.
  await mark([3], '2026-10-03')
  await mark([4], '2026-10-04')
  await sync(2)
  expect(await last()).toMatchObject({ stayed: 1, running: false })
  expect((await last())!.changes).toBeGreaterThan(0)
  await undo()
  expect(site.of(KITSU_NARUTO)!.progress).toBe(2)
  expect(await last()).toBeNull()
})

test('undo leaves a score she gave since, even one the Finder reads as its own', async () => {
  const { site, sync, rate, undo } = await useSync()
  site.put(KITSU_NARUTO, { progress: 1, ratingTwenty: 15 })
  await sync()
  await rate(3)
  await sync()
  site.put(KITSU_NARUTO, { ratingTwenty: 11 })
  expect(await undo()).toMatchObject({ status: 'undone', left: 1 })
  expect(site.of(KITSU_NARUTO)!.ratingTwenty).toBe(11)
})

test('her own score comes back even after the Finder gave the same Nota', async () => {
  const { site, sync, rate, undo } = await useSync()
  site.put(KITSU_NARUTO, { progress: 1, ratingTwenty: 15 })
  await sync()
  await rate(3)
  await sync()
  await rate(8)
  await sync()
  expect(site.of(KITSU_NARUTO)!.ratingTwenty).toBe(16)
  await undo()
  expect(site.of(KITSU_NARUTO)!.ratingTwenty).toBe(15)
})

test('undo takes out the entry the Finder put there', async () => {
  const { site, sync, mark, undo, here } = await useSync()
  await sync()
  await mark([1, 2])
  await sync()
  expect(site.of(KITSU_NARUTO)).toMatchObject({ progress: 2 })
  await undo()
  expect(site.of(KITSU_NARUTO)).toBeUndefined()
  await sync(2)
  expect(site.of(KITSU_NARUTO)).toBeUndefined()
  expect(await here()).toEqual([1, 2])
})

test('undo finishes again an entry that the Finder paused', async () => {
  const { site, sync, run, undo } = await useSync()
  site.put(KITSU_NARUTO, { progress: 4, status: 'completed' })
  await sync()
  await run(setShowState({ person, show: NARUTO, state: 'paused' }))
  await sync(2)
  expect(site.of(KITSU_NARUTO)).toMatchObject({
    progress: 4,
    status: 'on_hold',
  })
  expect(await undo()).toMatchObject({ undone: 1, left: 0 })
  expect(site.of(KITSU_NARUTO)!.status).toBe('completed')
})

test('and takes it out when it got there with a Nota, and was paused since', async () => {
  const { site, sync, mark, rate, run, undo } = await useSync()
  await sync()
  await rate(8)
  await sync(2)
  await run(setShowState({ person, show: NARUTO, state: 'paused' }))
  await mark([1])
  await sync(2)
  expect(site.of(KITSU_NARUTO)).toMatchObject({ progress: 1, ratingTwenty: 16 })
  await undo()
  expect(site.of(KITSU_NARUTO)).toBeUndefined()
})

test('and takes it out with its episodes already out', async () => {
  const { site, sync, mark, unmark, undo } = await useSync()
  await sync()
  await mark([1, 2])
  await sync(2)
  await unmark([1, 2])
  await sync(2)
  // The entry may have got something of hers: only an undo asks.
  expect(site.of(KITSU_NARUTO)).toMatchObject({ progress: 0 })
  await undo()
  expect(site.of(KITSU_NARUTO)).toBeUndefined()
})

test('and not one she wrote on since', async () => {
  const { site, sync, mark, undo } = await useSync()
  await sync()
  await mark([1, 2])
  await sync()
  site.put(KITSU_NARUTO, { notes: 'hers' })
  await undo()
  expect(site.of(KITSU_NARUTO)).toMatchObject({ progress: 2, notes: 'hers' })
})

test('a page that fails, or a pause Kitsu asks for, takes nothing out', async () => {
  const { sync, here, logins, ...scene } = await useSync(true)
  const site: KitsuSite = scene.site
  site.put(KITSU_NARUTO, { progress: 2 })
  await sync(2)
  const { cursor } = logins.records.get(person)!
  site.remove(KITSU_NARUTO)
  site.answers.push(refusal(429, 'wait', { 'retry-after': '120' }))
  await sync()
  expect(await here()).toEqual([1, 2])
  expect(logins.records.get(person)).toMatchObject({
    cursor,
    failure: 'HTTP 429',
    waitUntil: expect.any(Number),
  })
})

/** A show in several parts, each one an entry there. */
const useParts = () => partsOf(useAnime())

const partsOf = async (scene: ReturnType<typeof useAnime>) => {
  scene.add(TITAN, TITAN_SEASONS)
  await scene.update()
  const parts = (await scene.entries(TITAN)).flatMap(({ sites }) =>
    sites.flatMap(({ site, id, ranges }) =>
      site === 'kitsu' && ranges.length > 0 ? [{ id, ranges }] : [],
    ),
  )
  expect(parts.length).toBeGreaterThan(1)
  const site = onNetwork(
    new KitsuSite().knows(
      ...parts.map(({ id }) => ({ id, title: `Part ${id}`, episodes: 25 })),
    ),
  )
  const engine = makeEngine(
    { ...scene.fixture.vars, ...scene.vars },
    { services: [kitsuService(new KitsuLogins(site, person).connection, 0)] },
  )
  onTestFinished(() => engine.dispose())
  const sync = () => ok(engine.run(syncServices({ person, asked: true })))
  const [one, two] = parts as [(typeof parts)[0], (typeof parts)[0]]
  /** The first episodes of a part, as the Finder has them. */
  const episodesOf = ({ ranges }: typeof one, count: number) =>
    Array.from({ length: count }, (_, i) =>
      episodeId(TITAN, ranges[0]!.season!, ranges[0]!.from! + i),
    )
  return { site, engine, sync, one, two, episodesOf }
}

test('each part of a show has its own entry, progress and Nota', async () => {
  const { site, engine, sync, one, two, episodesOf } = await useParts()
  site.put(one.id, { progress: 1, ratingTwenty: 20 })
  await sync()
  await ok(
    engine.run(
      markEpisodes({
        person,
        show: TITAN,
        episodes: episodesOf(two, 1),
        date: '2026-10-02',
      }),
    ),
  )
  await sync()
  expect(site.of(one.id)).toMatchObject({ progress: 1, ratingTwenty: 20 })
  expect(site.of(two.id)).toMatchObject({ progress: 1, ratingTwenty: null })
})

test('counts that go down in too many titles stop the sync, but not the ones the Finder lowered', async () => {
  const { site, engine, sync, one, two, episodesOf } = await useParts()
  const stopped = async () =>
    (await ok(engine.run(serviceSummary({ person, service: 'kitsu' })))).stopped
  for (const { id } of [one, two])
    site.put(id, { progress: 3, ratingTwenty: 16 })
  await sync()
  const last = [one, two].map((part) => episodesOf(part, 3).at(-1)!)
  await ok(engine.run(unmarkEpisodes({ person, episodes: last })))
  await sync()
  await sync()
  expect([site.of(one.id)!.progress, site.of(two.id)!.progress]).toEqual([2, 2])
  expect(await stopped()).toBeNull()
  site.runUntil(Date.now() + 1000)
  for (const { id } of [one, two]) site.put(id, { progress: 1 })
  await sync()
  expect(await stopped()).toMatchObject({ titles: 2, of: 2 })
  // Nothing goes there while it waits for her.
  await ok(engine.run(unmarkEpisodes({ person, episodes: episodesOf(one, 1) })))
  await sync()
  expect(site.of(one.id)!.progress).toBe(1)
})
