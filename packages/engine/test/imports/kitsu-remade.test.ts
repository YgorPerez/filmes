// A show that she makes again on Kitsu after the Finder took it out there: an undo leaves it as she made it (#4952).
import { afterEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  answerServiceStop,
  kitsuService,
  makeEngine,
  serviceSummary,
  syncServices,
  undoServiceSends,
} from '../../src/index.ts'
import { NARUTO, useAnime } from '../anime-shows.ts'
import { FakeService } from '../sources/fake-service.ts'
import { KitsuLogins, onNetwork } from '../sources/kitsu-logins.ts'
import { KitsuSite } from '../sources/kitsu-site.ts'
import { diesAt, manyMapped } from './anilist-many.ts'
import { cutsAt, emptied, untilCut } from './cuts.ts'
import { KITSU_NARUTO, useSync as sceneOf } from './kitsu-scene.ts'
import { liveOf, ok, person } from './two-services.ts'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

type Hers = Parameters<Awaited<ReturnType<typeof sceneOf>>['site']['put']>[1]

const title = { kind: 'show', ids: { imdb: NARUTO } } as const

const PUT_AWAY = { on_hold: 'paused', dropped: 'left' } as const

/** Her Naruto on Kitsu, taken out there by the Finder an hour ago. One she
 * watches or has seen stays there with nothing in it: Kitsu gave that state. */
const outOfKitsu = async (was: Hers) => {
  const scene = await sceneOf(true)
  scene.site.runUntil(Date.now() - 30_000)
  const { site, simkl, sync } = scene
  site.put(KITSU_NARUTO, was)
  await sync(2)
  // The double makes it watched with the episodes, and she put it away.
  if (was.status === 'on_hold' || was.status === 'dropped') {
    simkl.does(person, {
      change: 'state',
      title,
      state: PUT_AWAY[was.status],
      at: new Date().toISOString(),
    })
    await sync(2)
  }
  await emptied(simkl, sync, async () => {
    // So few go without a question.
  })
  expect(site.of(KITSU_NARUTO) ?? null).toEqual(
    was.status === 'current' || was.status === 'completed'
      ? expect.objectContaining({ progress: 0, ratingTwenty: null })
      : null,
  )
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(Date.now() + 3_600_000)
  site.runUntil(Date.now() - 1000)
  return scene
}

const STATES = [
  ['planned', [0]],
  ['current', [0, 1, 4]],
  ['on_hold', [0, 1, 4]],
  ['dropped', [0, 1, 4]],
  ['completed', [4]],
] as const

test.each([
  ['film', 15, false],
  ['film', 15, true],
  ['show', 15, false],
  ['show', 15, true],
  ['show', null, false],
  ['show', null, true],
] as const)(
  'an undo leaves every %s that she made again, whatever it is by now (score %s before, synced: %s)',
  async (kind, had, synced) => {
    const episodes = kind === 'show' ? 4 : 1
    const again = STATES.flatMap(([status, all]) =>
      [...new Set(all.map((n) => Math.min(n, episodes)))].flatMap((progress) =>
        [null, 15, 8].map((ratingTwenty) => ({
          status,
          progress,
          ratingTwenty,
        })),
      ),
    )
    const anime = useAnime()
    const titles = manyMapped(
      anime,
      again.length,
      kind === 'show' ? episodes : undefined,
    )
    await anime.update()
    const site = onNetwork(new KitsuSite())
    for (const { there: id } of titles) {
      site.knows({
        id,
        title: `Title ${id}`,
        episodes,
        ...(kind === 'film' && { subtype: 'movie' }),
      })
      site.put(id, {
        status: kind === 'show' ? 'planned' : 'completed',
        progress: kind === 'show' ? 0 : 1,
        ratingTwenty: had,
      })
    }
    const simkl = new FakeService({ id: 'simkl' }).connect(person)
    const engine = makeEngine(
      { ...anime.fixture.vars, ...anime.vars },
      {
        services: [
          liveOf(simkl),
          kitsuService(new KitsuLogins(site, person).connection, 0),
        ],
      },
    )
    onTestFinished(() => engine.dispose())
    const sync = async (times = 1) => {
      for (let i = 0; i < times; i++)
        await ok(engine.run(syncServices({ person, asked: true })))
    }
    await sync(2)
    await emptied(simkl, sync, async () => {
      const { stopped } = await ok(
        engine.run(serviceSummary({ person, service: 'simkl' })),
      )
      await ok(
        engine.run(
          answerServiceStop({
            person,
            service: 'simkl',
            stop: stopped!.id,
            answer: 'confirm',
          }),
        ),
      )
    })
    expect(site.entries).toEqual([])
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.now() + 3_600_000)
    site.runUntil(Date.now() - 1000)
    for (const [n, is] of again.entries()) site.put(titles[n]!.there, is)
    const hers = structuredClone(site.entries)
    if (synced) await sync()
    expect(
      await ok(engine.run(undoServiceSends({ person, service: 'kitsu' }))),
    ).toMatchObject({ status: 'undone', undone: 0 })
    expect(site.entries).toEqual(hers)
    await sync(3)
    expect(site.entries).toEqual(hers)
  },
)

test.each(['rates', 'marks an episode'])(
  'once she made it again and %s here, the undo takes back only that',
  async (what) => {
    const { site, sync, undo, rate, mark } = await outOfKitsu({
      status: 'planned',
      ratingTwenty: 15,
    })
    site.put(KITSU_NARUTO, { status: 'planned' })
    await sync(2)
    vi.setSystemTime(Date.now() + 3_600_000)
    await (what === 'rates' ? rate(5) : mark([1]))
    await sync(2)
    expect(site.of(KITSU_NARUTO)).toMatchObject(
      what === 'rates' ? { ratingTwenty: 10 } : { progress: 1 },
    )
    vi.setSystemTime(Date.now() + 3_600_000)
    site.runUntil(Date.now())
    expect(await undo()).toMatchObject({ status: 'undone', left: 0 })
    expect(site.of(KITSU_NARUTO)).toMatchObject({
      status: 'planned',
      progress: 0,
      ratingTwenty: null,
    })
  },
)

const startedAt = '2015-03-04T12:00:00.000Z'

test.each([
  { status: 'planned', progress: 0, ratingTwenty: 15, startedAt },
  { status: 'current', progress: 2, ratingTwenty: 15, startedAt },
  { status: 'on_hold', progress: 2, ratingTwenty: 15, startedAt },
  { status: 'dropped', progress: 2, ratingTwenty: 15, startedAt },
  { status: 'completed', progress: 4, ratingTwenty: null, startedAt },
] as const)('an undo of %o ends the same wherever it is cut', async (was) => {
  for (const how of ['down', 'lost', 'taken', 'dies'] as const) {
    let wasCut = true
    let at = 1
    for (; wasCut; at++) {
      const scene = await outOfKitsu(was)
      const { site, sync, undo, restart, logins } = scene
      const lives =
        how === 'dies'
          ? diesAt(logins, at)
          : cutsAt(site, onNetwork, at, how, logins)
      await untilCut(undo(), how)
      wasCut = lives()
      if (how === 'dies') await restart()
      for (let i = 0; i < 4; i++) {
        vi.setSystemTime(Date.now() + 7 * 3_600_000)
        site.runUntil(Date.now())
        await sync()
      }
      const is = site.of(KITSU_NARUTO)
      expect([how, at, is]).toMatchObject([how, at, was])
      vi.useRealTimers()
    }
    // The last round had nothing left to cut.
    expect([how, at > 4]).toEqual([how, true])
  }
})

test.each(['another score', 'its first score'])(
  'a planned one that an undo put back stays planned as she gives it %s there',
  async (what) => {
    const had = what === 'its first score' ? null : 15
    const { site, sync, undo } = await outOfKitsu({
      status: 'planned',
      ratingTwenty: had,
    })
    await undo()
    await sync(2)
    expect(site.of(KITSU_NARUTO)).toMatchObject({
      status: 'planned',
      ratingTwenty: had,
    })
    vi.setSystemTime(Date.now() + 3_600_000)
    site.runUntil(Date.now() - 1000)
    site.put(KITSU_NARUTO, { ratingTwenty: 8 })
    for (let i = 0; i < 4; i++) {
      await sync()
      expect(site.of(KITSU_NARUTO)).toMatchObject({
        status: 'planned',
        progress: 0,
        ratingTwenty: 8,
      })
    }
  },
)

test('a removal that never got there and that nobody answered is undone, and is not hers', async () => {
  const { site, simkl, sync, undo } = await sceneOf(true)
  site.runUntil(Date.now() - 30_000)
  site.put(KITSU_NARUTO, { status: 'planned', ratingTwenty: 15 })
  await sync(2)
  const { fetch } = site
  const put = (to: typeof fetch) => {
    Object.assign(site, { fetch: to })
    onNetwork(site)
  }
  let lost = 0
  put(async (address, init) => {
    const method = address instanceof Request ? address.method : init?.method
    const body = typeof init?.body === 'string' ? init.body : ''
    if (method !== 'DELETE' && !body.includes('delete'))
      return await fetch(address, init)
    lost++
    throw new TypeError('it never got there')
  })
  await emptied(
    simkl,
    () => sync(),
    async () => {
      // So few go without a question.
    },
  )
  expect(lost).toBeGreaterThan(0)
  const has = site.of(KITSU_NARUTO)
  expect(has).toMatchObject({ status: 'planned', ratingTwenty: 15 })
  put(fetch)
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(Date.now() + 3_600_000)
  expect(await undo()).toMatchObject({ status: 'undone', left: 0 })
  expect(site.of(KITSU_NARUTO)).toEqual(has)
})

test('a planned one whose send to the other service she undid stays planned as she scores it', async () => {
  const { site, simkl, run, sync } = await sceneOf(true)
  site.runUntil(Date.now() - 30_000)
  site.put(KITSU_NARUTO, { status: 'planned' })
  await sync(2)
  expect(simkl.list(person)).toHaveLength(1)
  await run(undoServiceSends({ person, service: 'simkl' }))
  await sync()
  expect(simkl.list(person)).toEqual([])
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(Date.now() + 3_600_000)
  site.runUntil(Date.now() - 1000)
  site.put(KITSU_NARUTO, { ratingTwenty: 8 })
  for (let i = 0; i < 4; i++) {
    await sync()
    expect(site.of(KITSU_NARUTO)).toMatchObject({
      status: 'planned',
      progress: 0,
      ratingTwenty: 8,
    })
  }
  expect(simkl.list(person).map(({ change }) => change)).toContain('rated')
})
