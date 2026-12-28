// Her Kitsu through the whole sync (#4200), by its API in memory (`sources/kitsu-site.ts`): alone, with an imported file, and
// with a second service. `kitsu-safety.test.ts` has the random sequences.
import { afterEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  importAnimeFile,
  kitsuService,
  makeEngine,
  markEpisodes,
  setShowState,
  showStates,
  syncServices,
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

test('an episode unmarked here stays in the count of Kitsu, and does not come back', async () => {
  const { site, sync, unmark, here } = await useSync()
  site.put(KITSU_NARUTO, { progress: 3, ratingTwenty: 16 })
  await sync()
  await unmark([3])
  await sync(3)
  expect(await here()).toEqual([1, 2])
  expect(site.of(KITSU_NARUTO)!.progress).toBe(3)
  // Another thing of the entry moves, and it is no new viewing.
  site.runUntil(Date.now() + 1000)
  site.put(KITSU_NARUTO, { ratingTwenty: 18 })
  await sync(2)
  expect(await here()).toEqual([1, 2])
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
  const { site, sync, here, logins } = await useSync(true)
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

test('each part of a show has its own entry, progress and Nota', async () => {
  const scene = useAnime()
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
  site.put(one.id, { progress: 1, ratingTwenty: 20 })
  await sync()
  const [{ season, from }] = two.ranges as [(typeof two.ranges)[0]]
  await ok(
    engine.run(
      markEpisodes({
        person,
        show: TITAN,
        episodes: [episodeId(TITAN, season!, from!)],
        date: '2026-10-02',
      }),
    ),
  )
  await sync()
  expect(site.of(one.id)).toMatchObject({ progress: 1, ratingTwenty: 20 })
  expect(site.of(two.id)).toMatchObject({ progress: 1, ratingTwenty: null })
})
