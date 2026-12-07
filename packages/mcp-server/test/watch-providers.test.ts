// Where to watch in Brazil (#478) on what the MCP gives: each card of the
// Cartaz, and each film of the Recomendação.

import assert from 'node:assert/strict'
import { describe, test } from 'vite-plus/test'
import { useFixture } from '../../engine/test/fixture.ts'
import { RECORDINGS } from '../../engine/test/sources/support.ts'
import { connect } from './connect.ts'

const TMDB = {
  FILMES_TMDB_CHAVE: 'chave-de-teste',
  FILMES_GRAVACOES: RECORDINGS,
}

interface Film {
  readonly id: string
  readonly watchProviders?: {
    readonly link: string | null
    readonly flatrate: ReadonlyArray<{ readonly name: string }>
    readonly rent: ReadonlyArray<{ readonly name: string }>
  }
}

const byFilm = (films: ReadonlyArray<Film>) =>
  new Map(films.map((film) => [film.id, film.watchProviders]))

describe('where to watch', () => {
  test('a card of the Cartaz carries the Brazilian offers TMDB gives', async () => {
    const { ok } = await connect(useFixture(), null, TMDB)
    // Sal e Ferrugem (tt9000105) is among Bruno's first seven (#997).
    const recommendation = await ok('recommend', {
      attendees: ['dono'],
      count: 7,
    })

    const output = await ok('billboard', { session: recommendation.session.id })

    const providers = byFilm(output.billboard.films)
    const hours = providers.get('tt9000104')!
    assert.deepEqual(
      hours.flatrate.map((p) => p.name),
      ['Netflix', 'Claro video'],
    )
    assert.equal(
      hours.link,
      'https://www.themoviedb.org/movie/9104-as-horas-lentas/watch?locale=BR',
    )
    assert.deepEqual(providers.get('tt9000105')?.flatrate, [])
  })

  test('each film of the Recomendação carries them too, and no film TMDB does not know', async () => {
    const { ok } = await connect(useFixture(), null, TMDB)

    const recommendation = await ok('recommend', { attendees: ['dono'] })

    const providers = byFilm(recommendation.films)
    assert.deepEqual(
      providers.get('tt9000104')?.rent.map((p) => p.name),
      ['Google Play Filmes', 'Apple TV'],
    )
    const unknown = (recommendation.films as ReadonlyArray<Film>).filter(
      (f) => !['tt9000104', 'tt9000105', 'tt9000203'].includes(f.id),
    )
    assert.ok(unknown.length > 0)
    for (const film of unknown) assert.equal('watchProviders' in film, false)
  })

  test('without the TMDB key, no film has them, and the answer warns', async () => {
    const { ok } = await connect(useFixture())

    const recommendation = await ok('recommend', { attendees: ['dono'] })

    for (const film of recommendation.films as ReadonlyArray<Film>)
      assert.equal('watchProviders' in film, false)
    assert.ok(
      (recommendation.warnings as ReadonlyArray<string>).some((w) =>
        w.includes('FILMES_TMDB_CHAVE'),
      ),
    )
  })
})

describe('só o que temos (#496)', () => {
  test('recommend with onlyOurs keeps only what the services have', async () => {
    const { ok } = await connect(useFixture(), null, TMDB)

    const recommendation = await ok('recommend', {
      attendees: ['dono'],
      onlyOurs: { services: [8] },
    })

    assert.deepEqual(
      (recommendation.films as ReadonlyArray<Film>).map((f) => f.id),
      ['tt9000104'],
    )
    assert.deepEqual(recommendation.constraints.only_ours.services, [8])
  })
})

describe('só o que temos from a Casa (#500)', () => {
  test("with household and no services, it takes the Casa's", async () => {
    const { ok } = await connect(useFixture(), 'bruno', TMDB)
    await ok('household', {
      action: 'set_services',
      household: 'casa-do-bruno',
      services: [8, 1899],
    })

    const recommendation = await ok('recommend', {
      household: 'casa-do-bruno',
      onlyOurs: {},
    })

    assert.deepEqual(recommendation.constraints.only_ours.services, [8, 1899])
  })
})
