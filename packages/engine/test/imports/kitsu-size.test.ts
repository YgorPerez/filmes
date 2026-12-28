// A large Kitsu account (#4200): its list comes whole, page by page, and no part of the sync holds the server for long.
import { DatabaseSync } from 'node:sqlite'
import { monitorEventLoopDelay } from 'node:perf_hooks'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  answerServiceStop,
  kitsuService,
  makeEngine,
  personRate,
  serviceSummary,
  syncServices,
  undoServiceSends,
} from '../../src/index.ts'
import { useAnime as animeScene } from '../anime-shows.ts'
import { FakeService } from '../sources/fake-service.ts'
import { KitsuLogins, onNetwork } from '../sources/kitsu-logins.ts'
import { KitsuSite, refusal } from '../sources/kitsu-site.ts'
import { film, liveOf, ok, person } from './two-services.ts'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const SIZE = 1200
const FIRST = 500_000
const imdb = (n: number) => `tt8${String(n).padStart(6, '0')}`

/** Films that Kitsu and the Finder know, one more than `size`. */
const useFilms = async (size: number, simkl?: FakeService) => {
  const { fixture, vars, recordings, update } = animeScene()
  {
    using db = new DatabaseSync(fixture.database)
    const insert = db.prepare(
      "INSERT INTO filmes (id, titulo, ano, votos, kind) VALUES (?, 'Um', 2001, 900, 'film')",
    )
    db.exec('BEGIN')
    for (let n = 0; n <= size; n++) insert.run(imdb(n))
    db.exec('COMMIT')
  }
  const lists = join(recordings, 'anime', 'anime-lists.json')
  const known = JSON.parse(readFileSync(lists, 'utf8')) as unknown[]
  const films = Array.from({ length: size + 1 }, (_, n) => ({
    type: 'MOVIE',
    anidb_id: FIRST + n,
    imdb_id: [imdb(n)],
    kitsu_id: FIRST + n,
  }))
  writeFileSync(lists, JSON.stringify([...known, ...films]))
  await update()
  const site = onNetwork(new KitsuSite())
  const add = (n: number) =>
    site
      .knows({
        id: FIRST + n,
        title: `Film ${n}`,
        episodes: 1,
        subtype: 'movie',
      })
      .put(FIRST + n, { status: 'completed', progress: 1, ratingTwenty: 15 })
  const engine = makeEngine(
    { ...fixture.vars, ...vars },
    {
      services: [
        ...(simkl ? [liveOf(simkl)] : []),
        kitsuService(new KitsuLogins(site, person).connection, 0),
      ],
    },
  )
  onTestFinished(() => engine.dispose())
  const sync = () => ok(engine.run(syncServices({ person, asked: true })))
  return { site, engine, add, sync }
}

test('an account of 1200 films comes whole in seven pages, and a new one alone in two questions', async () => {
  const { site, engine, add, sync } = await useFilms(SIZE)
  for (let n = 0; n < SIZE; n++) add(n)
  const delay = monitorEventLoopDelay({ resolution: 10 })
  delay.enable()
  await sync()
  delay.disable()
  expect(site.asked.filter((one) => one.includes('sort=id'))).toHaveLength(7)
  expect(
    await ok(engine.run(serviceSummary({ person, service: 'kitsu' }))),
  ).toMatchObject({ titles: SIZE, stopped: null })
  // A machine under load is slower: this only finds work that never yields.
  expect(delay.max / 1e6).toBeLessThan(2000)
  site.asked.length = 0
  add(SIZE)
  await sync()
  expect(site.asked).toHaveLength(2)
  expect(site.written).toEqual([])
}, 60_000)

test('a large undo goes on at each sync while it gets anywhere, and waits when it does not', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  const films = 100
  const { site, engine, add, sync } = await useFilms(films)
  for (let n = 0; n < films; n++) add(n)
  await sync()
  const rated = await ok(
    engine.run(
      personRate({
        person,
        ratings: Array.from({ length: films }, (_, n) => ({
          film: imdb(n),
          rating: 3,
        })),
      }),
    ),
  )
  expect(rated).toBeTruthy()
  await sync()
  const back = () =>
    site.entries.filter(({ ratingTwenty }) => ratingTwenty === 15).length
  expect(back()).toBe(0)
  // Each run is cut after some saves, as when its time is over.
  let saves = 0
  let most = 15
  site.onRequest = (method) => {
    if (method !== 'GET' && ++saves > most)
      site.refusesWrites.push(refusal(503, 'down'))
  }
  const next = async () => {
    vi.setSystemTime(Date.now() + 16 * 60_000)
    saves = 0
    await sync()
    site.refusesWrites.length = 0
    return back()
  }
  await ok(engine.run(undoServiceSends({ person, service: 'kitsu' })))
  site.refusesWrites.length = 0
  let before = back()
  expect(before).toBe(15)
  for (let run = 0; run < 4; run++) {
    const now = await next()
    expect(now).toBe(before + 15)
    before = now
  }
  // Now it gets nowhere: after three tries like that, it waits.
  most = 0
  for (let run = 0; run < 3; run++) expect(await next()).toBe(before)
  site.asked.length = 0
  most = 1000
  await next()
  expect(back()).toBe(before)
  vi.setSystemTime(Date.now() + 6 * 60 * 60_000)
  expect(await next()).toBe(films)
}, 60_000)

test('undo makes again a film that the Finder took out, as it was', async () => {
  const simkl = new FakeService({ id: 'simkl' }).connect(person)
  const { site, engine, sync } = await useFilms(1, simkl)
  const hers = {
    status: 'completed',
    progress: 1,
    ratingTwenty: 15,
    startedAt: '2015-03-04T12:00:00.000Z',
    finishedAt: '2015-04-04T12:00:00.000Z',
    progressedAt: '2015-03-05T12:00:00.000Z',
  } as const
  site.knows({ id: FIRST, title: 'Film', episodes: 1, subtype: 'movie' })
  site.put(FIRST, hers)
  await sync()
  await sync()
  simkl.does(person, { change: 'unwatched', title: film(imdb(0)) })
  for (let run = 0; run < 3; run++) await sync()
  expect(site.of(FIRST)).toBeUndefined()
  expect(
    await ok(engine.run(undoServiceSends({ person, service: 'kitsu' }))),
  ).toMatchObject({ status: 'undone', left: 0 })
  expect(site.of(FIRST)).toMatchObject(hers)
})

test.each([
  ['planned', { status: 'planned', progress: 0 }],
  [
    'planned, with a score',
    { status: 'planned', progress: 0, ratingTwenty: 8 },
  ],
  ['dropped', { status: 'dropped', progress: 0 }],
] as const)(
  'an undo leaves a film that she made again there as %s',
  async (_, again) => {
    const simkl = new FakeService({ id: 'simkl' }).connect(person)
    const { site, engine, add, sync } = await useFilms(1, simkl)
    add(0)
    await sync()
    await sync()
    for (const change of ['unwatched', 'unrated'] as const)
      simkl.does(person, { change, title: film(imdb(0)) })
    for (let run = 0; run < 3; run++) await sync()
    expect(site.of(FIRST)).toBeUndefined()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.now() + 3_600_000)
    site.runUntil(Date.now() - 1000)
    site.put(FIRST, again)
    const hers = { ...site.of(FIRST)! }
    expect(
      await ok(engine.run(undoServiceSends({ person, service: 'kitsu' }))),
    ).toMatchObject({ status: 'undone', undone: 0 })
    expect(site.of(FIRST)).toEqual(hers)
    for (let run = 0; run < 3; run++) await sync()
    expect(site.of(FIRST)).toEqual(hers)
  },
)

test('an undo ends with more than 1000 of her titles hidden there', async () => {
  const simkl = new FakeService({ id: 'simkl' }).connect(person)
  const films = 1050
  const { site, engine, add, sync } = await useFilms(films, simkl)
  site.hidesAdult = true
  for (let n = 0; n <= films; n++) add(n)
  await sync()
  await sync()
  for (const n of [0, 1])
    for (const change of ['unwatched', 'unrated'] as const)
      simkl.does(person, { change, title: film(imdb(n)) })
  for (let run = 0; run < 3; run++) await sync()
  expect([site.of(FIRST), site.of(FIRST + 1)]).toEqual([undefined, undefined])
  // All but the second one are hidden from her by now.
  for (let n = 0; n <= films; n++)
    if (n !== 1) site.anime.get(FIRST + n)!.ageRating = 'R18'
  expect(
    await ok(engine.run(undoServiceSends({ person, service: 'kitsu' }))),
  ).toEqual({ status: 'running' })
  expect(site.of(FIRST + 1)).toMatchObject({
    status: 'completed',
    ratingTwenty: 15,
  })
  await sync()
  expect(
    await ok(engine.run(undoServiceSends({ person, service: 'kitsu' }))),
  ).toEqual({ status: 'nothing' })
}, 60_000)

test('thousands gone at once stop and ask, with no question for each one', async () => {
  const films = 1500
  const { site, engine, add, sync } = await useFilms(films)
  for (let n = 0; n < films; n++) add(n)
  await sync()
  for (let n = 0; n < films; n++) site.remove(FIRST + n)
  site.asked.length = 0
  await sync()
  expect(
    site.asked.filter((one) => one.includes('/anime?')).length,
  ).toBeLessThanOrEqual(50)
  const { stopped } = await ok(
    engine.run(serviceSummary({ person, service: 'kitsu' })),
  )
  expect(stopped).toMatchObject({ titles: 1000, of: films })
  // The ones nobody asked about stay until then, and are a question too.
  await ok(
    engine.run(
      answerServiceStop({
        person,
        service: 'kitsu',
        stop: stopped!.id,
        answer: 'confirm',
      }),
    ),
  )
  await sync()
  await sync()
  expect(
    (await ok(engine.run(serviceSummary({ person, service: 'kitsu' }))))
      .stopped,
  ).toMatchObject({ titles: 500, of: 500 })
}, 60_000)
