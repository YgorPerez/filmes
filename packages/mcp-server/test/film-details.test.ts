// `film_details` (#574): the Ficha técnica of films in the chat, and the
// ClassInd and top-3 cast that `recommend` and `billboard` carry.
import assert from 'node:assert/strict'
import { describe, test } from 'vite-plus/test'
import { useFixture } from '../../engine/test/fixture.ts'
import { RECORDED } from '../../engine/test/sources/support.ts'
import { connect } from './connect.ts'

describe('film_details', () => {
  test('gives a fixture film its Ficha técnica and a short line in Portuguese', async () => {
    const c = await connect(useFixture(), 'bruno')

    const { films } = await c.ok('film_details', { films: ['tt9055801'] })

    const [film] = films
    assert.equal(film.id, 'tt9055801')
    assert.equal(film.title, 'Ficha Completa')
    assert.equal(film.year, 2019)
    assert.equal(film.ageRating, '14')
    assert.deepEqual(film.crew.director, [
      { id: 'Q9055801', name: 'Irene Faria' },
    ])
    assert.equal(
      film.text,
      'Terra Firme, 2019 · 1h44 · 14 anos · Direção: Irene Faria · ' +
        'Elenco: Zeca Prates, Bruna Leal, Ana Torres',
    )
  })

  test('a film with nothing says only its year', async () => {
    const c = await connect(useFixture(), 'bruno')

    const { films } = await c.ok('film_details', {
      films: ['tt9055802', 'tt9000101'],
    })

    assert.deepEqual(
      films.map((f: { id: string }) => f.id),
      ['tt9055802', 'tt9000101'],
    )
    assert.equal(films[0].text, '2020')
    assert.match(films[1].text, /· Livre ·/)
  })

  test("with TMDB, the cast's characters and TMDB's notice once", async () => {
    const c = await connect(useFixture(), 'bruno', RECORDED)

    const { films, attributions } = await c.ok('film_details', {
      films: ['tt9055801', 'tt9055802'],
    })

    assert.deepEqual(films[0].cast[0], {
      id: 'Q9055811',
      name: 'Zeca Prates',
      photo: 'https://image.tmdb.org/t/p/w185/zEcAPrAtEs.jpg',
      character: 'Tomé',
    })
    // TMDB's BR certification when Wikidata has no ClassInd.
    assert.equal(films[1].ageRating, '10')
    assert.equal(films[1].ageRatingSource, 'TMDB')
    assert.equal(films[0].attributions, undefined)
    assert.deepEqual(
      attributions.map((a: { source: string }) => a.source),
      ['TMDB'],
    )
  })

  test('an id out of the Catálogo answers unknown_target', async () => {
    const c = await connect(useFixture(), 'bruno')

    const answer = await c.error('film_details', {
      films: ['tt9055801', 'tt0000000'],
    })

    assert.equal(answer.error.code, 'unknown_target')
  })

  test('takes at most 10 films', async () => {
    const c = await connect(useFixture(), 'bruno')

    const answer = await c.call('film_details', {
      films: Array.from({ length: 11 }, (_, i) => `tt90551${i + 10}`),
    })

    assert.equal(answer.isError, true)
  })
})

describe('recommend and billboard', () => {
  type Card = { id: string; ageRating: unknown; cast: unknown }
  const byId = (films: Card[]) =>
    Object.fromEntries(films.map((f) => [f.id, f]))

  test('carry each film ClassInd and the first names of its cast', async () => {
    const c = await connect(useFixture(), 'bruno')

    const output = await c.ok('recommend', { attendees: ['dono'], count: 15 })
    const { billboard } = await c.ok('billboard', {
      session: output.session.id,
    })

    for (const films of [output.films, billboard.films]) {
      const film = byId(films)
      // As Horas Lentas: ClassInd 12, no cast in the Catálogo.
      assert.equal(film.tt9000104?.ageRating, '12')
      assert.deepEqual(film.tt9000104?.cast, [])
      // Voo Noturno: no ClassInd; of the IMDb top 3, one has an item.
      assert.equal(film.tt9001902?.ageRating, null)
      assert.deepEqual(film.tt9001902?.cast, ['Rita Lobo'])
    }
  })

  test("billboard carries each card's whole Ficha técnica, for the MCP Apps card (#572)", async () => {
    const c = await connect(useFixture(), 'bruno')
    const output = await c.ok('recommend', { attendees: ['dono'], count: 15 })

    const { billboard } = await c.ok('billboard', {
      session: output.session.id,
    })

    const film = Object.fromEntries(
      billboard.films.map((f: { id: string; details: unknown }) => [
        f.id,
        f.details,
      ]),
    )
    assert.equal(film.tt9000104?.crew.director[0].name, 'Helena Prado')
    assert.equal(film.tt9001902?.cast[0].name, 'Rita Lobo')
  })
})
