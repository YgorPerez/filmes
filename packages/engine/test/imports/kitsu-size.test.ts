// A large Kitsu account (#4200): its list comes whole, page by page, and no part of the sync holds the server for long.
import { DatabaseSync } from 'node:sqlite'
import { monitorEventLoopDelay } from 'node:perf_hooks'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  kitsuService,
  makeEngine,
  serviceSummary,
  syncServices,
} from '../../src/index.ts'
import { useAnime } from '../anime-shows.ts'
import { KitsuLogins, onNetwork } from '../sources/kitsu-logins.ts'
import { KitsuSite } from '../sources/kitsu-site.ts'
import { ok, person } from './two-services.ts'

afterEach(() => vi.unstubAllGlobals())

const SIZE = 1200
const FIRST = 500_000
const imdb = (n: number) => `tt8${String(n).padStart(6, '0')}`

test('an account of 1200 films comes whole in seven pages, and a new one alone in two questions', async () => {
  const { fixture, vars, recordings, update } = useAnime()
  {
    using db = new DatabaseSync(fixture.database)
    const insert = db.prepare(
      "INSERT INTO filmes (id, titulo, ano, votos, kind) VALUES (?, 'Um', 2001, 900, 'film')",
    )
    db.exec('BEGIN')
    for (let n = 0; n <= SIZE; n++) insert.run(imdb(n))
    db.exec('COMMIT')
  }
  const lists = join(recordings, 'anime', 'anime-lists.json')
  const known = JSON.parse(readFileSync(lists, 'utf8')) as unknown[]
  const films = Array.from({ length: SIZE + 1 }, (_, n) => ({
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
  for (let n = 0; n < SIZE; n++) add(n)
  const engine = makeEngine(
    { ...fixture.vars, ...vars },
    { services: [kitsuService(new KitsuLogins(site, person).connection, 0)] },
  )
  onTestFinished(() => engine.dispose())
  const sync = () => ok(engine.run(syncServices({ person, asked: true })))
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
