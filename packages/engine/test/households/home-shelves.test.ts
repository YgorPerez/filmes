import { DatabaseSync } from 'node:sqlite'
import { withObserver } from '@filmes/engine/sqlite-observer'
import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  accountShelves,
  type AdminJobs,
  castVotes,
  choiceSettingsSet,
  filmPage,
  makeAdminJobs,
  makeEngine,
  recommendSession,
  shelfPage,
  tvPosition,
  type Vars,
  warmHomes,
  warmHomesDaily,
  warmOtherHomes,
  warmTastes,
  watchlistAdd,
} from '../../src/index.ts'
import { type Fixture, useFixture } from '../fixture.ts'
import { tasteWeights } from '../recommendation/support.ts'
import { viewingFixture } from './support.ts'

// The home's shelves (#2632): one computation per Pessoa while her taste
// data stays the same, shared by the loads that ask meanwhile.

const homeEngine = (vars: Vars, options?: Pick<AdminJobs, 'home'>) => {
  const engine = makeEngine(vars, options)
  onTestFinished(() => engine.dispose())
  let computed = 0
  const load = async (person: string) => {
    const outcome = await engine.run(accountShelves(person), {
      owner: person,
      onTiming: (name) => {
        if (name === 'finderFilms') computed += 1
      },
    })
    if (outcome.exitCode !== 0) throw new Error(JSON.stringify(outcome))
    return outcome.output
  }
  return { engine, load, computed: () => computed }
}

test('two home loads at once for one Pessoa run one computation', async () => {
  const f = useFixture()
  const home = homeEngine(f.vars)
  const [first, second] = await Promise.all([
    home.load('bruno'),
    home.load('bruno'),
  ])
  expect(second).toEqual(first)
  expect(home.computed()).toBe(1)
})

test('a reload costs no computation, a playback position neither, and a new watchlist film does', async () => {
  const { f, token, film } = await viewingFixture(useFixture())
  const home = homeEngine(f.vars)
  const before = await home.load('bruno')
  await home.load('bruno')
  expect(home.computed()).toBe(1)
  const played = await home.engine.run(
    tvPosition(token, ['bruno'], film, 500, [0]),
  )
  expect(played.exitCode).toBe(0)
  expect(await home.load('bruno')).toEqual(before)
  expect(home.computed()).toBe(1)
  const added = await home.engine.run(
    watchlistAdd({ person: 'bruno', film: 'tt9000303', addedBy: 'bruno' }),
    { owner: 'bruno' },
  )
  expect(added.exitCode).toBe(0)
  await home.load('bruno')
  expect(home.computed()).toBe(2)
})

test('a Session of others costs no computation, and each change in hers does', async () => {
  const home = homeEngine(useFixture().vars)
  const open = async (attendees: string[]) => {
    const [owner = ''] = attendees
    const outcome = await home.engine.run(recommendSession({ attendees }), {
      owner,
    })
    if (outcome.exitCode !== 0) throw new Error(JSON.stringify(outcome))
    const { session, films } = outcome.output
    return { owner, session: session.id, film: films[0]!.id }
  }
  const swipeNo = async (on: Awaited<ReturnType<typeof open>>) => {
    const voted = await home.engine.run(
      castVotes({
        session: on.session,
        person: on.owner,
        version: 1,
        votes: [{ film: on.film, vote: 'no' }],
      }),
      { owner: on.owner },
    )
    expect(voted.exitCode).toBe(0)
  }
  await home.load('bruno')
  await swipeNo(await open(['iara', 'teo']))
  await home.load('bruno')
  expect(home.computed()).toBe(1)
  const hers = await open(['bruno', 'teo'])
  await home.load('bruno')
  expect(home.computed()).toBe(2)
  await swipeNo(hers)
  await home.load('bruno')
  expect(home.computed()).toBe(3)
})

test('new settings show at once, even when they land while the old home is computed', async () => {
  const f = useFixture()
  const before = await homeEngine(f.vars).load('bruno')
  const home = homeEngine(f.vars)
  const [, saved] = await Promise.all([
    home.load('bruno'),
    home.engine.run(
      choiceSettingsSet({
        person: 'bruno',
        settings: { film: { min_rating: 9 } },
      }),
      { owner: 'bruno' },
    ),
  ])
  expect(saved.exitCode).toBe(0)
  const after = await home.load('bruno')
  expect(after).not.toEqual(before)
  expect(after).toEqual(await homeEngine(f.vars).load('bruno'))
})

/** Bruno with 50 more Notas, on films that 12 users of the MovieLens sample
 * rated too, each user 60 films. */
const manyNotas = (fixture: Fixture) => {
  using db = new DatabaseSync(fixture.database)
  db.exec(`
    CREATE TEMP TABLE f AS SELECT id, row_number() OVER (ORDER BY id) AS i
      FROM (SELECT id FROM filmes WHERE kind = 'film' ORDER BY id LIMIT 60);
    CREATE TEMP TABLE u AS SELECT 1000 + i AS usuario
      FROM f WHERE i <= 12;
    INSERT INTO notas (fato_id, pessoa, filme_id, nota, data, fonte)
      SELECT 'notas:many-' || i, 'bruno', id, 0.5 + (i * 7 % 10) * 0.5,
             '2026-0' || (1 + i % 9) || '-01', 'IMDb' FROM f WHERE i <= 50;
    INSERT INTO notas_gosto_movielens
      SELECT usuario, id, 0.5 + ((usuario * 3 + i * 7) % 10) * 0.5 FROM u, f;
    INSERT INTO percentis_gosto_movielens
      SELECT DISTINCT usuario, nota, nota / 5.5
      FROM notas_gosto_movielens WHERE usuario > 1000;`)
}

test('with many Notas, other requests get a turn while the taste sample is read, and the Notas previstas stay the same', async () => {
  const fixture = useFixture()
  manyNotas(fixture)
  const home = homeEngine({ ...fixture.vars, ...tasteWeights(fixture, 5, 5) })
  let turn = 0
  let waiting = true
  const count = () => {
    turn += 1
    if (waiting) setImmediate(count)
  }
  setImmediate(count)
  // Each read of the sample: the turn of the event loop and its rows.
  const reads: Array<{ turn: number; rows: number }> = []
  const rows = await withObserver(
    {
      gitFork() {},
      opened(_, db) {
        const prepare = db.prepare.bind(db)
        db.prepare = (sql) => {
          const statement = prepare(sql)
          if (!sql.includes('notas_gosto_movielens')) return statement
          const all = statement.all.bind(statement)
          return Object.assign(statement, {
            all: (...params: never[]) => {
              const rows = all(...params)
              reads.push({ turn, rows: rows.length })
              return rows
            },
          })
        }
      },
    },
    () => home.load('bruno'),
  )
  waiting = false
  // Her 50 films have 12 ratings each: no read brings half of them, and no
  // two reads run in one turn.
  expect(Math.max(...reads.map((read) => read.rows))).toBeLessThan(300)
  expect(new Set(reads.map((read) => read.turn)).size).toBe(reads.length)
  const predicted = rows.flatMap((row) =>
    row.films.flatMap((film) =>
      'predicted' in film ? [[film.id, film.predicted]] : [],
    ),
  )
  // What one read of the whole sample gave.
  expect(predicted).toEqual([
    ['tt9001904', { value: 8.4, confidence: 0.43 }],
    ['tt9004801', { value: 9.55, confidence: 0.43 }],
    ['tt9004901', { value: 7.25, confidence: 0.43 }],
    ['tt9004804', { value: 6.86, confidence: 0.29 }],
    ['tt9003501', { value: 1.5, confidence: 0.43 }],
    ['tt9005502', { value: 4.18, confidence: 0.29 }],
    ['tt9005501', { value: 3.8, confidence: 0.43 }],
    ['tt9004803', { value: 2.65, confidence: 0.43 }],
  ])
})

/** A home whose rows come from the worker thread, as in the app, and what
 * was asked of it. */
const workerHome = (vars: Vars) => {
  const jobs = makeAdminJobs(vars)
  onTestFinished(() => jobs.dispose())
  const asked: Parameters<AdminJobs['home']>[0][] = []
  const home = homeEngine(vars, {
    home: (request) => {
      asked.push(request)
      return jobs.home(request)
    },
  })
  return { ...home, asked }
}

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
