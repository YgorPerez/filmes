import { DatabaseSync } from 'node:sqlite'
import { withObserver } from '@filmes/engine/sqlite-observer'
import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  accountShelves,
  choiceSettingsSet,
  filmPage,
  makeAdminJobs,
  shelfPage,
  warmHomes,
  warmHomesDaily,
  warmOtherHomes,
  warmTastes,
} from '../../src/index.ts'
import { useFixture } from '../fixture.ts'
import { tasteWeights } from '../recommendation/support.ts'
import { homeEngine, manyNotas, workerHome } from './home-engine.ts'

// The home's shelves made in the worker thread, on demand or ahead of who asks.

test('the worker thread gives the same home, in one job, and its shelves serve the pages', async () => {
  const f = useFixture()
  const home = workerHome(f.vars)
  const rows = await home.load('bruno')
  expect(rows).toEqual(await homeEngine(f.vars).load('bruno'))
  await home.load('bruno')
  const page = await home.engine.run(
    shelfPage({ person: 'bruno', shelf: 'para-voce' }),
  )
  expect(page).toEqual(
    await f.run(shelfPage({ person: 'bruno', shelf: 'para-voce' })),
  )
  expect(home.asked).toEqual([{ person: 'bruno', shelves: true, shows: {} }])
})

test('new settings ask the worker again, and the old shelves are gone', async () => {
  const f = useFixture()
  const home = workerHome(f.vars)
  await home.load('bruno')
  await home.engine.run(
    choiceSettingsSet({
      person: 'bruno',
      settings: { film: { min_rating: 9 } },
    }),
    { owner: 'bruno' },
  )
  expect(await home.load('bruno')).toEqual(
    await homeEngine(f.vars).load('bruno'),
  )
})

test("a failed job is the home's error, and the next load asks again", async () => {
  const f = useFixture()
  const jobs = makeAdminJobs(f.vars)
  onTestFinished(() => jobs.dispose())
  let failing = true
  const { engine } = homeEngine(f.vars, {
    home: async (request) =>
      failing
        ? { exitCode: 1, output: { error: { code: 'internal', message: 'x' } } }
        : jobs.home(request),
  })
  const failed = await engine.run(accountShelves('bruno'))
  expect(failed).toMatchObject({ output: { error: { message: 'x' } } })
  failing = false
  expect((await engine.run(accountShelves('bruno'))).exitCode).toBe(0)
})

test('the homes made ahead are the ones of who was active last, and cost their first load nothing', async () => {
  const f = useFixture()
  const home = workerHome(f.vars)
  const warmed = await home.engine.run(warmHomes)
  expect(warmed).toEqual({ exitCode: 0, output: home.asked.length })
  const people = home.asked.map((request) => request.person)
  expect(people).toContain('bruno')
  await home.load('bruno')
  expect(home.asked).toHaveLength(people.length)
})

test('the homes are made as the day turns, and again at 05:00 (#3166)', async () => {
  const f = useFixture()
  const home = workerHome(f.vars)
  vi.useFakeTimers({
    toFake: ['Date', 'setTimeout', 'clearTimeout'],
    now: new Date('2026-11-19T23:59:00-03:00'),
  })
  onTestFinished(() => void vi.useRealTimers())
  const made: number[] = []
  const hear = () => new Promise<void>((heard) => (told = heard))
  let told = () => {}
  const midnight = hear()
  void home.engine.run(
    warmHomesDaily((homes) => {
      made.push(homes)
      told()
    }),
  )
  await vi.advanceTimersByTimeAsync(59_000)
  expect(home.asked).toHaveLength(0)
  await vi.advanceTimersByTimeAsync(3000)
  await midnight
  expect(home.asked.map((request) => request.person)).toContain('bruno')
  const morning = hear()
  await vi.advanceTimersByTimeAsync(5 * 3600_000)
  await morning
  expect(made).toHaveLength(2)
})

test('the homes left are made after those, and no first load is left to compute (#3168)', async () => {
  const f = useFixture()
  // Seven Pessoas with a taste, two past the five made first.
  using db = new DatabaseSync(f.database)
  db.exec(`INSERT INTO watchlist (fato_id, pessoa, filme_id, data, fonte)
    SELECT 'watchlist:' || slug, slug, 'tt9000303', '2026-01-01', 'Pessoa' FROM pessoas
    WHERE slug NOT IN (SELECT pessoa FROM watchlist)`)
  const home = workerHome(f.vars)
  await home.engine.run(warmHomes)
  const first = home.asked.map((request) => request.person)
  expect(first).toHaveLength(5)
  const others = await home.engine.run(warmOtherHomes)
  const later = home.asked.slice(5).map((request) => request.person)
  expect(others).toEqual({ exitCode: 0, output: later.length })
  expect(later.length).toBeGreaterThan(0)
  expect(new Set([...first, ...later]).size).toBe(home.asked.length)
  await home.load(later[0]!)
  expect(home.asked).toHaveLength(5 + later.length)
})

test('the taste neighbours read after the start serve the first title page (#3168)', async () => {
  const f = useFixture()
  manyNotas(f)
  const vars = { ...f.vars, ...tasteWeights(f, 5, 5) }
  let reads = 0
  await withObserver(
    {
      gitFork() {},
      opened(_, db) {
        const prepare = db.prepare.bind(db)
        db.prepare = (sql) => {
          const statement = prepare(sql)
          if (!sql.includes('WHERE g.filme_id IN')) return statement
          const all = statement.all.bind(statement)
          return Object.assign(statement, {
            all: (...params: never[]) => {
              reads += 1
              return all(...params)
            },
          })
        }
      },
    },
    async () => {
      const page = filmPage({ id: 'tt9001904', viewer: 'bruno' })
      const cold = await homeEngine(vars).engine.run(page)
      expect(reads).toBeGreaterThan(0)

      const { engine } = homeEngine(vars)
      expect((await engine.run(warmTastes)).exitCode).toBe(0)
      reads = 0
      expect(await engine.run(page)).toEqual(cold)
      expect(reads).toBe(0)
    },
  )
})
