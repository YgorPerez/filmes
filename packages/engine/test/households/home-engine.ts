import { DatabaseSync } from 'node:sqlite'
import { onTestFinished } from 'vite-plus/test'
import {
  accountShelves,
  type AdminJobs,
  makeAdminJobs,
  makeEngine,
  reloadIfBehind,
  type Vars,
} from '../../src/index.ts'
import { type Fixture } from '../fixture.ts'

/** An engine whose home loads count how many computed the shelves. */
export const homeEngine = (vars: Vars, options?: Pick<AdminJobs, 'home'>) => {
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

/** Bruno with 50 more Notas, on films that 12 users of the MovieLens sample
 * rated too, each user 60 films. */
export const manyNotas = (fixture: Fixture) => {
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

/** A home whose rows come from the worker thread, as in the app, and what
 * was asked of it. */
export const workerHome = (vars: Vars) => {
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

/** What names the engine of an app built by the deploy. */
export const BUILT = { FILMES_ENGINE_CODE: 'c0ffee1' }

/** The home of an app just started: its start-up reload has run, as before
 * the warm-up, and nothing is in its memory. */
export const startedHome = async (f: Fixture, vars: Vars = BUILT) => {
  await f.ok(reloadIfBehind, vars)
  return workerHome({ ...f.vars, ...vars })
}

/** How many jobs bruno's home asks for in an app just started. */
export const jobsAfterRestart = async (f: Fixture, vars?: Vars) => {
  const home = await startedHome(f, vars)
  await home.load('bruno')
  return home.asked.length
}
