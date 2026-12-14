// The heavy admin reads in a worker thread (#1032): while `evaluate` or the
// replay of the Sessions runs, the engine of the process keeps answering.
import { join } from 'node:path'
import { describe, expect, onTestFinished, test } from 'vite-plus/test'
import {
  browseCatalog,
  checkDatabase,
  makeAdminJobs,
  makeEngine,
  type EvaluationProgress,
} from '../../src/index.ts'
import { useFixture } from '../fixture.ts'
import { tasteWeights } from '../recommendation/support.ts'

const useJobs = () => {
  const fixture = useFixture()
  const vars = {
    ...fixture.vars,
    FILMES_AVALIACOES: join(fixture.root, 'avaliacoes'),
  }
  const jobs = makeAdminJobs(vars)
  const engine = makeEngine(vars)
  onTestFinished(async () => {
    await jobs.dispose()
    await engine.dispose()
  })
  return { jobs, engine }
}

describe('admin jobs in a worker (#1032)', () => {
  test('a cheap request answers while evaluate runs', async () => {
    const { jobs, engine } = useJobs()
    let finished = false
    const { promise: started, resolve: start } =
      Promise.withResolvers<EvaluationProgress>()
    const run = jobs.evaluate(false, start)
    void run.then(() => {
      finished = true
    })
    // The worker has begun measuring: the first progress event is 0%.
    expect((await started).progress).toBe(0)
    const cheap = await engine.run(checkDatabase)
    expect(cheap.exitCode).toBe(0)
    expect(finished).toBe(false)
    const outcome = await run
    if (outcome.exitCode !== 0) throw new Error(JSON.stringify(outcome))
    expect(outcome.output.offline.people.heldOut4Plus).toBe(5)
  })

  test('a second request joins the running job', async () => {
    const { jobs } = useJobs()
    const heard: number[] = []
    const first = jobs.evaluate(false)
    const second = jobs.evaluate(false, ({ progress }) => heard.push(progress))
    expect(second).toBe(first)
    expect((await second).exitCode).toBe(0)
    expect(heard.at(-1)).toBe(100)
  })
})

describe('admin jobs in a worker (#1032)', () => {
  test('the replay of the Sessions runs in the worker too', async () => {
    const { jobs } = useJobs()
    const replay = jobs.replaySessions()
    expect(jobs.replaySessions()).toBe(replay)
    const outcome = await replay
    if (outcome.exitCode !== 0) throw new Error(JSON.stringify(outcome))
    expect(outcome.output.summary.sessions).toBe(outcome.output.sessions.length)
  })

  test("a Pessoa's Notas previstas are computed and stored in the worker (#1703)", async () => {
    const fixture = useFixture()
    const vars = { ...fixture.vars, ...tasteWeights(fixture, 3, 5) }
    const jobs = makeAdminJobs(vars)
    const asked: string[] = []
    const engine = makeEngine(vars, { predictions: (p) => asked.push(p) })
    onTestFinished(async () => {
      await jobs.dispose()
      await engine.dispose()
    })

    const run = jobs.predictions('bruno')
    expect(jobs.predictions('bruno')).toBe(run)
    const outcome = await run
    if (outcome.exitCode !== 0) throw new Error(JSON.stringify(outcome))
    const page = await engine.run(
      browseCatalog({ sort: 'predicted', person: 'bruno' }),
    )
    if (page.exitCode !== 0) throw new Error(JSON.stringify(page))

    expect(outcome.output.person).toBe('bruno')
    expect(outcome.output.films).toBeGreaterThan(0)
    expect(page.output.predicted).toEqual({ computing: false })
    expect(page.output.films[0]?.predicted).toBeGreaterThan(0)
    expect(asked).toEqual([])
  })
})
