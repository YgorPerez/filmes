// A service that takes a write and does not keep it (#5177): what no read ever showed there is no removal of hers, and
// takes nothing out of the Finder or of another service.
import { afterEach, expect, test, vi } from 'vite-plus/test'
import { personSeen, simklService } from '../../src/index.ts'
import { useAnime as animeFixture } from '../anime-shows.ts'
import { aniDay } from '../sources/anilist-site.ts'
import { FakeService } from '../sources/fake-service.ts'
import { SimklLogins, SimklSite } from '../sources/simkl-site.ts'
import { aniListScene, SPIRITED, SPIRITED_THERE } from './anilist-scene.ts'
import { KITSU_NARUTO, useSync as kitsuScene } from './kitsu-scene.ts'
import { FILM, useTrakt } from './trakt-scene.ts'
import {
  FILMS,
  film,
  liveOf,
  person,
  rated,
  unwatched,
  useTwo,
  watched,
} from './two-services.ts'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

/** The number of Spirited Away on Simkl, in its anime catalogue. */
const SPIRITED_SIMKL = 39079
const DAY = '2023-05-06'

/** The engine keeps the first `fetch` it finds, so it is one for the file. */
let answers: typeof fetch
const network: typeof fetch = (address, init) => answers(address, init)
/** The site of the scene that has just begun, and maybe a Simkl beside it. */
const joinNetwork = (simkl?: SimklSite) => {
  const own = globalThis.fetch
  answers = (address, init) =>
    simkl &&
    new URL(address instanceof Request ? address.url : address).host ===
      'api.simkl.com'
      ? simkl.fetch(address, init)
      : own(address, init)
  vi.stubGlobal('fetch', network)
}

/** AniList, which has seen the film, beside a Simkl. */
const useBoth = async () => {
  const simkl = new SimklSite()
  simkl.applies = true
  simkl.known.set(SPIRITED_SIMKL, {
    kind: 'anime',
    simkl: SPIRITED_SIMKL,
    ids: { imdb: SPIRITED },
    title: 'Spirited Away',
    anime_type: 'movie',
    status: 'completed',
  })
  const { connection } = new SimklLogins(simkl, person)
  const live = simklService(
    { ...connection, writeToken: connection.accessToken },
    0,
  )
  const scene = await aniListScene(animeFixture(), { others: [live] })
  joinNetwork(simkl)
  scene.site.put(SPIRITED_THERE, {
    status: 'COMPLETED',
    progress: 1,
    completedAt: aniDay(DAY),
  })
  return {
    ...scene,
    simkl,
    there: () => simkl.find({ simkl: SPIRITED_SIMKL }),
    paths: () => simkl.sent.map(({ path }) => path),
  }
}

const SEEN_THERE = { status: 'COMPLETED', completedAt: aniDay(DAY) }

test('an anime film goes to Simkl as finished, on its day', async () => {
  const { site, sync, seen, there, paths } = await useBoth()
  await sync(3)
  expect(there()).toMatchObject({
    status: 'completed',
    watchedAt: `${DAY}T12:00:00.000Z`,
  })
  expect(paths()).toEqual(['/sync/history'])
  expect(site.of(SPIRITED_THERE)).toMatchObject(SEEN_THERE)
  expect(await seen(SPIRITED)).toBe(true)
})

test('one that Simkl leaves in watching stays seen here and on AniList', async () => {
  const { site, simkl, sync, seen, there, paths, sent } = await useBoth()
  simkl.unfinished.add(SPIRITED_SIMKL)
  await sync(4)
  expect(there()).toMatchObject({ status: 'watching' })
  expect(site.of(SPIRITED_THERE)).toMatchObject(SEEN_THERE)
  expect(sent()).toEqual([])
  expect(await seen(SPIRITED)).toBe(true)
  // It does not go again and again.
  expect(paths()).toEqual(['/sync/history'])
  // Once she finishes it there, it is seen there as anywhere, and she may take it out.
  simkl.put({ ...there()!, status: 'completed', watchedAt: `${DAY}T12:00:00Z` })
  await sync(2)
  simkl.remove(SPIRITED_SIMKL)
  await sync(2)
  expect(await seen(SPIRITED)).toBe(false)
  expect(site.of(SPIRITED_THERE)).toBeUndefined()
})

test('a film that was erased comes back everywhere once it is marked here on its day', async () => {
  const { site, simkl, sync, seen, there, run } = await useBoth()
  await sync(3)
  simkl.remove(SPIRITED_SIMKL)
  await sync(3)
  expect(site.of(SPIRITED_THERE)).toBeUndefined()
  expect(await seen(SPIRITED)).toBe(false)
  await run(personSeen({ person, film: SPIRITED, watched: DAY }))
  await sync(4)
  expect(site.of(SPIRITED_THERE)).toMatchObject(SEEN_THERE)
  expect(there()).toMatchObject({ status: 'completed' })
  expect(await seen(SPIRITED)).toBe(true)
})

const [ONE] = FILMS as [string]
const seen = watched(ONE)
const nota = rated(ONE, 8)
const planned = {
  change: 'state',
  title: { kind: 'show', ids: { imdb: 'tt9050701' } },
  state: 'planned',
  at: '2026-10-02T21:00:00Z',
} as const
const gone = {
  watched: unwatched(ONE),
  rated: { change: 'unrated', title: film(ONE) },
  state: { change: 'unlisted', title: planned.title },
} as const

const cases = (['simkl', 'kitsu'] as const).flatMap((id) =>
  [seen, nota, planned].map((change) => [id, change.change, change] as const),
)

test.each(cases)(
  '%s does not keep a %s that went there: nothing leaves, and it goes once',
  async (id, field, change) => {
    const { simkl, kitsu, sync } = useTwo()
    const [here, there] = id === 'simkl' ? [simkl, kitsu] : [kitsu, simkl]
    here.connect(person)
    there.connect(person, field === 'rated' ? [seen] : [])
    if (field === 'rated') await sync()
    there.does(person, change)
    await sync()
    expect(here.list(person)).toContainEqual(change)
    here.does(person, gone[field])
    here.written.length = 0
    for (let i = 0; i < 3; i++) await sync()
    expect(there.list(person)).toContainEqual(change)
    expect(here.written.flatMap(({ changes }) => changes)).toEqual([])
  },
)

test.each(cases)(
  '%s loses a %s that a read had shown: it leaves everywhere',
  async (id, field, change) => {
    const { simkl, kitsu, sync } = useTwo()
    const [here, there] = id === 'simkl' ? [simkl, kitsu] : [kitsu, simkl]
    here.connect(person)
    there.connect(person, field === 'rated' ? [seen] : [])
    if (field === 'rated') await sync()
    there.does(person, change)
    await sync()
    await sync()
    here.does(person, gone[field])
    for (let i = 0; i < 3; i++) await sync()
    expect(there.list(person)).not.toContainEqual(change)
  },
)

test('a value that was not kept goes again once she changes it', async () => {
  const { simkl, kitsu, sync } = useTwo()
  simkl.connect(person, [seen])
  kitsu.connect(person, [seen])
  await sync()
  kitsu.does(person, nota)
  await sync()
  simkl.does(person, gone.rated)
  await sync()
  await sync()
  const newer = rated(ONE, 9, '2026-10-05T21:00:00Z')
  kitsu.does(person, newer)
  await sync()
  await sync()
  expect(simkl.list(person)).toContainEqual(newer)
  expect(kitsu.list(person)).toContainEqual(newer)
})

test('Trakt answers without the watch after its hour: it stays here and on Simkl', async () => {
  vi.useFakeTimers({
    toFake: ['Date'],
    now: Date.parse('2026-11-20T12:00:00Z'),
  })
  const { site, simkl, sync, here, later } = useTrakt()
  simkl.connect(person, [watched(FILM)])
  await sync()
  expect(site.of(FILM)).toHaveLength(1)
  site.plays = []
  for (let i = 0; i < 4; i++) {
    later(61)
    await sync()
  }
  expect(here().has(FILM)).toBe(true)
  expect(simkl.list(person)).toContainEqual(watched(FILM))
  expect(site.posts('history')).toHaveLength(1)
})

test('and a watch that Trakt had shown inside that hour leaves by her hand', async () => {
  vi.useFakeTimers({
    toFake: ['Date'],
    now: Date.parse('2026-11-20T12:00:00Z'),
  })
  const { site, simkl, sync, here, later } = useTrakt()
  simkl.connect(person, [watched(FILM)])
  await sync()
  later(5)
  await sync()
  site.plays = []
  for (let i = 0; i < 2; i++) {
    later(61)
    await sync()
  }
  expect(here().has(FILM)).toBe(false)
  expect(simkl.list(person)).not.toContainEqual(watched(FILM))
})

test('AniList without the entry the Finder put there takes nothing out', async () => {
  const simkl = new FakeService({ id: 'simkl' }).connect(person)
  const {
    site,
    sync,
    seen: isSeen,
    sent,
  } = await aniListScene(animeFixture(), {
    others: [liveOf(simkl)],
  })
  joinNetwork()
  await sync()
  simkl.does(person, watched(SPIRITED))
  await sync()
  expect(site.of(SPIRITED_THERE)).toMatchObject({ status: 'COMPLETED' })
  site.remove(SPIRITED_THERE)
  sent()
  await sync(3)
  expect(await isSeen(SPIRITED)).toBe(true)
  expect(simkl.list(person)).toContainEqual(watched(SPIRITED))
  expect(sent()).toEqual([])
})

test('nor does Kitsu', async () => {
  const { site, sync, mark, rate, here, rating } = await kitsuScene()
  joinNetwork()
  // Only a count of entries that changed has it read whole again.
  site.knows({ id: 999, title: 'Another', episodes: 1, ageRating: 'PG' })
  site.put(999, { status: 'planned' })
  await sync()
  await mark([1, 2])
  await rate(8)
  await sync()
  expect(site.of(KITSU_NARUTO)).toMatchObject({ progress: 2, ratingTwenty: 16 })
  site.remove(KITSU_NARUTO)
  site.remove(999)
  await sync(3)
  expect(await here()).toEqual([1, 2])
  expect(await rating()).toEqual([8])
  expect(site.of(KITSU_NARUTO)).toBeUndefined()
})
