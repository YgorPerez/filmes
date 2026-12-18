import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import { browseCatalog, makeEngine } from '@filmes/engine'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { RECORDINGS } from '../../../packages/engine/test/sources/support'
import * as engines from './engine'
import { appHomeShelves } from './sessions'
import { logEngineError } from './engine'
import { appVisitorHome } from './operations'
import { visitorHome } from './visitor-home'

// Hoje for a visitor (#2063): Nos cinemas and the Catálogo's most voted films by genre, nothing of a Pessoa; a Dono's
// Prateleiras as before. Through the engine over the fixture, as the app reads it.

function useFixtureEngine() {
  // TMDB's lists of the Lançamentos, from the recordings.
  const engine = makeEngine({
    ...useFixture().vars,
    FILMES_TMDB_CHAVE: 'x',
    FILMES_GRAVACOES: RECORDINGS,
  })
  onTestFinished(engine.dispose)
  return engine
}

test('a visitor’s Hoje is Nos cinemas, then the genres by votes, with no taste of anyone', async () => {
  const engine = useFixtureEngine()
  const { shelves } = await visitorHome(engine, logEngineError)
  const [cinema, ...genres] = shelves
  expect(cinema).toMatchObject({
    key: 'cinema',
    title: 'Nos cinemas',
    href: '/lancamentos?onde=cinema',
  })
  expect(cinema!.films.length).toBeGreaterThan(0)
  expect(genres.map((row) => row.title)).toContain('Drama')
  expect(genres.map((row) => row.title)).toContain('Comédia')
  const drama = genres.find((row) => row.title === 'Drama')!
  expect(drama).toMatchObject({ key: 'genre', href: '/explorar?genero=Drama' })
  // The Catálogo's order by votes, the same for anyone.
  const byVotes = await engine.run(
    browseCatalog({ genres: ['Drama'], sort: 'votes', limit: 12 }),
  )
  if (byVotes.exitCode !== 0) throw new Error('browse failed')
  expect(drama.films.map((film) => film.id)).toEqual(
    byVotes.output.films.map((film) => film.id),
  )
  expect(drama.total).toBe(byVotes.output.total)
  for (const row of shelves) {
    expect(row.films.length).toBeGreaterThan(0)
    for (const film of row.films) {
      expect(film).not.toHaveProperty('seen')
      expect(film).not.toHaveProperty('predicted')
    }
  }
})

test('a visitor’s Hoje the engine refused is left without its rows, and read again', async () => {
  const engine = useFixtureEngine()
  const refused = {
    exitCode: 1,
    output: { error: { code: 'x', message: 'x' } },
  }
  const failing = vi.spyOn(engine, 'run').mockResolvedValue(refused as never)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(engines, 'appEngine').mockReturnValue(engine)
  expect(await appVisitorHome()).toEqual({ shelves: [] })
  failing.mockRestore()
  const { shelves } = await appVisitorHome()
  expect(shelves.length).toBeGreaterThan(0)
})

test('the app keeps a visitor’s Hoje, and a Dono still gets her own Prateleiras', async () => {
  const engine = useFixtureEngine()
  const run = vi.spyOn(engine, 'run')
  vi.spyOn(engines, 'appEngine').mockReturnValue(engine)
  const first = await appVisitorHome()
  const calls = run.mock.calls.length
  expect(await appVisitorHome()).toBe(first)
  expect(run.mock.calls.length).toBe(calls)

  // Bruno's are his own, none of the visitor's: with 11 Notas, under the
  // 20 of `[rating_percentile] min_ratings`, he still gets his Para você,
  // as the app's Início and `/prateleiras/para-voce` show it (#2184).
  const own = await appHomeShelves('bruno')
  expect(own.shelves[0]?.slug).toBe('para-voce')
  expect(own.shelves[0]?.films.length).toBeGreaterThan(0)
  expect(own.shelves.map((s) => s.key)).not.toContain('cinema')
})
