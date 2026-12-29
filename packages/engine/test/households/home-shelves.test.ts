import { once } from 'node:events'
import type { Worker } from 'node:worker_threads'
import { withObserver } from '@filmes/engine/sqlite-observer'
import { expect, onTestFinished, test } from 'vite-plus/test'
import {
  accountShelves,
  castVotes,
  choiceSettingsSet,
  createHousehold,
  makeAdminJobs,
  markEpisodes,
  recommendSession,
  tvPosition,
  watchlistAdd,
  shelfPage,
} from '../../src/index.ts'
import { useFixture } from '../fixture.ts'
import { tasteWeights } from '../recommendation/support.ts'
import { homeEngine, manyNotas, workerHome } from './home-engine.ts'
import { VILA, viewingFixture } from './support.ts'

// The home's shelves (#2632): one computation per Pessoa while her taste
// data stays the same, shared by the loads that ask meanwhile.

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

/** Her next opens find old rows: new ones are made once, behind (#5151). */
const remade = async (home: ReturnType<typeof workerHome>) =>
  await expect.poll(home.made, { timeout: 10_000 }).toBe(2)

test('a reload costs no computation, a playback position neither, and a new watchlist film does', async () => {
  const { f, token, film } = await viewingFixture(useFixture())
  const home = workerHome(f.vars)
  const before = await home.load('bruno')
  await home.load('bruno')
  expect(home.made()).toBe(1)
  const played = await home.engine.run(
    tvPosition(token, ['bruno'], film, 500, [0]),
  )
  expect(played.exitCode).toBe(0)
  expect(await home.load('bruno')).toEqual(before)
  expect(home.made()).toBe(1)
  const added = await home.engine.run(
    watchlistAdd({ person: 'bruno', film: 'tt9000303', addedBy: 'bruno' }),
    { owner: 'bruno' },
  )
  expect(added.exitCode).toBe(0)
  await home.load('bruno')
  await remade(home)
})

/** Opens Sessions and swipes No in them. */
const sessionsOf = (home: ReturnType<typeof workerHome>) => ({
  open: async (attendees: string[]) => {
    const [owner = ''] = attendees
    const outcome = await home.engine.run(recommendSession({ attendees }), {
      owner,
    })
    if (outcome.exitCode !== 0) throw new Error(JSON.stringify(outcome))
    const { session, films } = outcome.output
    return { owner, session: session.id, film: films[0]!.id }
  },
  swipeNo: async (on: { owner: string; session: string; film: string }) => {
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
  },
})

test('a Session of others costs no computation, and one of hers does', async () => {
  const home = workerHome(useFixture().vars)
  const { open, swipeNo } = sessionsOf(home)
  await home.load('bruno')
  await swipeNo(await open(['iara', 'teo']))
  await home.load('bruno')
  expect(home.made()).toBe(1)
  await open(['bruno', 'teo'])
  await home.load('bruno')
  await remade(home)
})

test('a Voto in a Session of hers costs a computation', async () => {
  const home = workerHome(useFixture().vars)
  const { open, swipeNo } = sessionsOf(home)
  const hers = await open(['bruno', 'teo'])
  await home.load('bruno')
  await swipeNo(hers)
  expect(home.made()).toBe(1)
  await home.load('bruno')
  await remade(home)
})

test("a change to a Casa costs no computation, nor does another Pessoa's episode, and hers does (Falha 10)", async () => {
  const home = workerHome(useFixture().vars)
  const mark = async (person: string) => {
    const marked = await home.engine.run(
      markEpisodes({ person, show: VILA, episodes: ['tt9050711'] }),
      { owner: person },
    )
    expect(marked.exitCode).toBe(0)
  }
  const before = await home.load('bruno')
  const created = await home.engine.run(createHousehold({ name: 'Nova' }), {
    owner: 'bruno',
  })
  expect(created.exitCode).toBe(0)
  expect(await home.load('bruno')).toEqual(before)
  await mark('iara')
  expect(await home.load('bruno')).toEqual(before)
  expect(home.made()).toBe(1)
  await mark('bruno')
  await home.load('bruno')
  await remade(home)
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
    ['tt9004801', { value: 9.55, confidence: 0.43 }],
    ['tt9001904', { value: 8.4, confidence: 0.43 }],
    ['tt9004901', { value: 7.25, confidence: 0.43 }],
    ['tt9004804', { value: 6.86, confidence: 0.29 }],
    ['tt9003501', { value: 1.5, confidence: 0.43 }],
    ['tt9005502', { value: 4.18, confidence: 0.29 }],
    ['tt9005501', { value: 3.8, confidence: 0.43 }],
    ['tt9004803', { value: 2.65, confidence: 0.43 }],
  ])
})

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
  expect(home.asked).toEqual([
    {
      person: 'bruno',
      shelves: true,
      shows: {},
      titleNames: { main: 'brazilian', second: 'automatic' },
    },
  ])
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

test('a home and a refresh of stored predictions never hold two worker heaps', async () => {
  const jobs = makeAdminJobs(useFixture().vars)
  let live = 0
  let peak = 0
  let starts = 0
  const started = (worker: Worker) => {
    starts++
    peak = Math.max(peak, ++live)
    worker.once('exit', () => {
      live--
    })
  }
  process.on('worker', started)
  try {
    const home = () =>
      jobs.home({
        person: 'bruno',
        shelves: true,
        shows: {},
        titleNames: { main: 'brazilian', second: 'automatic' },
      })
    const predictions = () => jobs.predictions('iara')
    for (const [first, second] of [
      [home, predictions],
      [predictions, home],
    ] as const) {
      const ready = once(process, 'worker')
      const running = first()
      await ready
      const results = await Promise.all([running, second()])
      expect(results.map((result) => result.exitCode)).toEqual([0, 0])
    }
    expect(starts).toBe(4)
    expect(peak).toBe(1)
  } finally {
    process.off('worker', started)
    await jobs.dispose()
  }
})
