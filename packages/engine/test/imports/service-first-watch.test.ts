import { afterEach, expect, test, vi } from 'vite-plus/test'
import { useAnime as animeOf } from '../anime-shows.ts'
import { FakeService } from '../sources/fake-service.ts'
import { aniListScene, SECOND, titan } from './anilist-scene.ts'
import { liveOf, person } from './two-services.ts'

// She takes an episode out here, and later sees it on an AniList that never had it. AniList says no day of a watch, so what
// tells that it is new is that a read did not have it before.

afterEach(() => {
  vi.useRealTimers()
})

const later = (ms = 3_600_000) => vi.setSystemTime(Date.now() + ms)

const outHere = async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-20T10:00:00Z'))
  const simkl = new FakeService({
    id: 'simkl',
    numbers: ['mal'],
    sinceCursor: false,
  }).connect(person)
  const s = await aniListScene(animeOf(), { others: [liveOf(simkl)] })
  s.logins.people.delete(person)
  await s.mark([titan(2, 1), titan(2, 2)])
  await s.sync(2)
  later()
  await s.unmark([titan(2, 1), titan(2, 2)])
  await s.sync()
  later()
  return s
}

test('an episode she took out here and then sees on AniList is seen again', async () => {
  const { site, logins, sync, history } = await outHere()
  logins.people.add(person)
  await sync(2)
  later()
  site.put(SECOND, { progress: 2 })
  await sync(3)
  expect(site.of(SECOND)?.progress).toBe(2)
  expect(await history()).toEqual([titan(2, 1), titan(2, 2)])
})

test('what an AniList she connects already had of it goes, as she took it out here', async () => {
  const { site, logins, sync, history } = await outHere()
  site.put(SECOND, { progress: 2 })
  logins.people.add(person)
  await sync(3)
  expect(await history()).toEqual([])
})

test.each(['adult', 'not known'])(
  'one AniList hides (%s) was there all the time, and is not seen again',
  async (how) => {
    const { site, logins, sync, history } = await outHere()
    site.put(SECOND, { progress: 2 })
    const is = how === 'adult' ? true : null
    const media = site.media.get(SECOND)!
    site.knows({ ...media, isAdult: is })
    logins.people.add(person)
    await sync(2)
    later()
    site.knows({ ...media, isAdult: false })
    await sync(3)
    expect(await history()).toEqual([])
  },
)
