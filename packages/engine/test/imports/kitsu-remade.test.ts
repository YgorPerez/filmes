// A show that she makes again on Kitsu after the Finder took it out there: an undo leaves it as she made it (#4952).
import { afterEach, expect, test, vi } from 'vite-plus/test'
import { NARUTO } from '../anime-shows.ts'
import { KITSU_NARUTO, useSync as sceneOf } from './kitsu-scene.ts'
import { person } from './two-services.ts'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const title = { kind: 'show', ids: { imdb: NARUTO } } as const
type Hers = Parameters<Awaited<ReturnType<typeof sceneOf>>['site']['put']>[1]

/** Her Naruto on Kitsu, taken out there by the Finder an hour ago. */
const outOfKitsu = async (was: Hers) => {
  const scene = await sceneOf(true)
  scene.site.runUntil(Date.now() - 30_000)
  const { site, simkl, sync } = scene
  site.put(KITSU_NARUTO, was)
  await sync(2)
  for (const change of ['unrated', 'unlisted'] as const)
    simkl.does(person, { change, title })
  await sync(3)
  expect(site.of(KITSU_NARUTO)).toBeUndefined()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(Date.now() + 3_600_000)
  site.runUntil(Date.now() - 1000)
  return scene
}

test.each<[string, Hers, Hers]>([
  ['dropped', { ratingTwenty: 15 }, { status: 'dropped' }],
  ['completed', { ratingTwenty: 15 }, { status: 'completed', progress: 4 }],
  ['planned, with a score', { ratingTwenty: 15 }, { ratingTwenty: 8 }],
  ['planned, with its first score', {}, { ratingTwenty: 8 }],
])(
  'an undo leaves a show that she made again there as %s',
  async (_, was, again) => {
    for (const synced of [true, false]) {
      const { site, sync, undo } = await outOfKitsu({
        status: 'planned',
        ...was,
      })
      site.put(KITSU_NARUTO, { status: 'planned', ...again })
      const hers = { ...site.of(KITSU_NARUTO)! }
      if (synced) await sync()
      expect(await undo()).toMatchObject({ status: 'undone', undone: 0 })
      expect(site.of(KITSU_NARUTO)).toEqual(hers)
      await sync(3)
      expect(site.of(KITSU_NARUTO)).toEqual(hers)
      vi.useRealTimers()
    }
  },
)
