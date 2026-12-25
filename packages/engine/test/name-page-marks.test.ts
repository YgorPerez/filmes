import { expect, onTestFinished, test } from 'vite-plus/test'
import {
  type EngineServices,
  makeEngine,
  markEpisodes,
  namePage,
  type Run,
} from '../src/index.ts'
import type { Effect } from 'effect'
import { type Fixture, useFixture } from './fixture.ts'
import { RECORDINGS } from './sources/support.ts'
import { VILA } from './households/support.ts'
import { watch } from './social/watch.ts'

// The page of a name is kept between requests (#890) and says what the viewer saw: her own changes must show at once.

const FILM = 'tt9000303'
const NAME = 'Q9000003'
/** A page without TMDB's answer is not kept. */
const TMDB = { FILMES_TMDB_CHAVE: 'x', FILMES_GRAVACOES: RECORDINGS }

/** One engine for the whole test, as in the app: what it keeps is what is
 * under test. */
const viewing = ({ vars }: Fixture) => {
  const engine = makeEngine({ ...vars, ...TMDB })
  onTestFinished(() => engine.dispose())
  const run = async <A, E>(
    action: Effect.Effect<A, E, EngineServices | Run>,
  ) => {
    const outcome = await engine.run(action, { owner: 'bruno' })
    if (outcome.exitCode !== 0) throw new Error(JSON.stringify(outcome))
    return outcome.output
  }
  const marksOf = async (name: string, film: string) => {
    const { roles } = await run(namePage({ id: name, viewer: 'bruno' }))
    return roles.flatMap((r) => r.films).find((f) => f.id === film)?.viewer
  }
  return { run, marksOf }
}

test('an episode she marks shows the series as seen on the page of a name of it', async () => {
  const { run, marksOf } = viewing(useFixture())
  expect(await marksOf('Q9050902', VILA)).toMatchObject({ seen: false })
  await run(
    markEpisodes({ person: 'bruno', show: VILA, episodes: ['tt9050711'] }),
  )
  expect(await marksOf('Q9050902', VILA)).toMatchObject({ seen: true })
})

test('a Nota she gives shows on the page of a name of the film', async () => {
  const { run, marksOf } = viewing(useFixture())
  expect(await marksOf(NAME, FILM)).toMatchObject({ rating: 7 })
  await run(watch('bruno', { film: FILM, rating: 9 }))
  expect(await marksOf(NAME, FILM)).toMatchObject({ rating: 9, seen: true })
})
