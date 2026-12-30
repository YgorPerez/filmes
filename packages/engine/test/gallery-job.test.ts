import { DatabaseSync } from 'node:sqlite'
import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  browseOptions,
  browseTags,
  makeAdminJobs,
  makeEngine,
  popularTags,
  type AdminJobs,
  type Engine,
  type Outcome,
  warmGallery,
} from '../src/index.ts'
import { useFixture } from './fixture.ts'

// What the Galeria reads first comes from the worker thread (#5546).

const answers = async (engine: Engine) => [
  await engine.run(browseOptions),
  await engine.run(popularTags()),
  await engine.run(browseTags({})),
]

const useScene = (gallery?: AdminJobs['gallery']) => {
  const fixture = useFixture()
  const jobs = makeAdminJobs(fixture.vars)
  const engine = (options = {}) => {
    const made = makeEngine(fixture.vars, options)
    onTestFinished(() => made.dispose())
    return made
  }
  onTestFinished(() => jobs.dispose())
  return {
    alone: engine(),
    app: engine({ gallery: gallery ?? jobs.gallery }),
    /** Leaves the file with none of the rows the values are made of. */
    empty: () => {
      using db = new DatabaseSync(fixture.database)
      db.exec(
        'DELETE FROM posicoes_das_tags; DELETE FROM generos_imdb; DELETE FROM tags_movielens',
      )
    },
    jobs,
  }
}

test('the app answers with the values the worker read, the same as its own', async () => {
  const { alone, app, empty } = useScene()
  const own = await answers(alone)
  expect(own.map(({ exitCode }) => exitCode)).toEqual([0, 0, 0])
  expect(await app.run(warmGallery)).toMatchObject({ exitCode: 0 })
  // Only what came from the worker can still tell of these rows.
  empty()
  expect(await answers(app)).toEqual(own)
})

test('who asks before the worker ends waits for its values', async () => {
  let started = () => {}
  const begun = new Promise<void>((resolve) => (started = resolve))
  let end = () => {}
  const ended = new Promise<void>((resolve) => (end = resolve))
  const s = useScene(async () => {
    const found = await s.jobs.gallery()
    started()
    await ended
    return found
  })
  const own = await s.alone.run(popularTags())
  const warming = s.app.run(warmGallery)
  await begun
  s.empty()
  const asked = s.app.run(popularTags())
  end()
  expect(await asked).toEqual(own)
  expect(await warming).toMatchObject({ exitCode: 0 })
})

test('with no worker the app reads them itself, and says why', async () => {
  const said = vi.spyOn(console, 'log').mockImplementation(() => {})
  onTestFinished(() => said.mockRestore())
  const { alone, app } = useScene(async (): Promise<Outcome<never>> => ({
    exitCode: 1,
    output: { error: { code: 'internal', message: 'gone' } },
  }))
  expect(await app.run(warmGallery)).toMatchObject({ exitCode: 0 })
  expect(await answers(app)).toEqual(await answers(alone))
  expect(said.mock.calls.flat().join(' ')).toContain(
    "the Galeria's worker failed: internal",
  )
})
