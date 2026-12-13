// `browse_catalog` (#555): the Galeria (#554) for the chat, with genres,
// countries and languages named in Portuguese or by id.
import assert from 'node:assert/strict'
import { describe, test } from 'vite-plus/test'
import { useFixture } from '../../engine/test/fixture.ts'
import { connect } from './connect.ts'

const ids = (page: { films: Array<{ id: string }> }) =>
  page.films.map((f) => f.id)

describe('browse_catalog', () => {
  test('filters by genre names in Portuguese or as the IMDb writes them', async () => {
    const c = await connect(useFixture(), 'bruno', {}, { admin: false })

    const names = (await c.client.listTools()).tools.map((t) => t.name)
    const page = await c.ok('browse_catalog', {
      genres: ['romance', 'Ficção Cientifica'],
    })
    const byId = await c.ok('browse_catalog', { genres: ['Sci-Fi'] })

    assert.ok(names.includes('browse_catalog'))
    // Labirinto de Espelhos (tt9053003) is the fixture's other Sci-Fi.
    assert.deepEqual(ids(page), [
      'tt9000102',
      'tt9000105',
      'tt9004804',
      'tt9053003',
    ])
    assert.equal(page.total, 4)
    assert.equal(page.next, null)
    assert.deepEqual(page.films[1].genres, [
      'Aventura',
      'Ficção científica',
      'Suspense',
    ])
    assert.deepEqual(ids(byId), ['tt9000105', 'tt9053003'])
  })

  test('takes the orders of #1543: shortest, and predicted, stored in the call (#1703)', async () => {
    const c = await connect(useFixture(), 'bruno')

    const short = await c.ok('browse_catalog', { sort: 'shortest', limit: 3 })
    const predicted = await c.ok('browse_catalog', { sort: 'predicted' })

    const runtimes = short.films.map((f: { runtime: number }) => f.runtime)
    assert.deepEqual(
      runtimes,
      runtimes.toSorted((a: number, b: number) => a - b),
    )
    // Bruno's rated films are out of the pool (#1588); with no worker, the
    // engine stores his Notas previstas in the call (#1703).
    assert.deepEqual(predicted.predicted, { computing: false })
    assert.equal(predicted.total, 109)
  })

  test('sorts by IMDb rating above 25,000 votes unless minVotes replaces the floor', async () => {
    const c = await connect(useFixture(), 'bruno')

    const ranked = await c.ok('browse_catalog', {
      sort: 'rating',
      limit: 60,
    })
    const explicitFloor = await c.ok('browse_catalog', {
      sort: 'rating',
      minVotes: 25000,
      limit: 60,
    })
    const lowerFloor = await c.ok('browse_catalog', {
      sort: 'rating',
      minVotes: 1000,
      limit: 60,
    })

    assert.equal(ranked.total, explicitFloor.total)
    assert.deepEqual(ids(ranked), ids(explicitFloor))
    assert.ok(
      ranked.films.every((film: { votes: number }) => film.votes >= 25000),
    )
    assert.equal(ids(lowerFloor)[0], 'tt9005605')
  })

  test('kind show browses the Séries de TV; films otherwise (#531)', async () => {
    const c = await connect(useFixture(), 'bruno')

    const shows = await c.ok('browse_catalog', { kind: 'show' })
    const films = await c.ok('browse_catalog', { since: 2019, until: 2019 })

    assert.deepEqual(ids(shows), ['tt9050701', 'tt9050702', 'tt9050703'])
    assert.ok(!ids(films).includes('tt9050701'))
  })

  test('q searches the titles with the other filters, and names people (#1477)', async () => {
    const c = await connect(useFixture(), 'bruno')

    const page = await c.ok('browse_catalog', {
      q: 'mare',
      genres: ['Romance'],
    })
    const person = await c.ok('browse_catalog', { q: 'helena prado' })

    assert.deepEqual(ids(page), ['tt9000102'])
    assert.deepEqual(person.people, [
      { id: 'Q9000001', name: 'Helena Prado', role: 'director' },
    ])
  })

  test('maxAgeRating keeps the films rated up to the badge (#1102)', async () => {
    const c = await connect(useFixture(), 'bruno')

    const page = await c.ok('browse_catalog', {
      maxAgeRating: 'L',
      sort: 'title',
    })

    assert.deepEqual(ids(page).sort(), ['tt9000101', 'tt9000102'])
  })

  test('a country and a language by name or by Wikidata item', async () => {
    const c = await connect(useFixture(), 'bruno')

    const country = await c.ok('browse_catalog', { country: 'portugal' })
    const countryId = await c.ok('browse_catalog', { country: 'Q9055402' })
    const language = await c.ok('browse_catalog', { language: 'Espanhol' })

    // One country per film (#1155): Maré Baixa (102), of Brasil and
    // Portugal, is Brasil's.
    assert.deepEqual(ids(country), ['tt9000402'])
    assert.deepEqual(ids(countryId), ['tt9000402'])
    assert.deepEqual(ids(language), ['tt9000301', 'tt9000302'])
  })

  test('the cursor gives the next page, with no repeat', async () => {
    const c = await connect(useFixture(), 'bruno')

    const first = await c.ok('browse_catalog', { minVotes: 50000, limit: 2 })
    const second = await c.ok('browse_catalog', {
      minVotes: 50000,
      limit: 2,
      cursor: first.next,
    })

    assert.deepEqual(ids(first), ['tt9000601', 'tt9000701'])
    assert.deepEqual(ids(second), ['tt9000103', 'tt9000602'])
    assert.equal(second.total, 4)
    assert.equal(second.next, null)
  })

  test('an unknown genre, country or language is invalid_usage', async () => {
    const c = await connect(useFixture(), 'bruno')

    const genre = await c.error('browse_catalog', { genres: ['Faroeste x'] })
    const country = await c.error('browse_catalog', { country: 'Atlântida' })
    const language = await c.error('browse_catalog', { language: 'élfico' })

    assert.equal(genre.error.code, 'invalid_usage')
    assert.match(genre.error.message, /Faroeste x/)
    assert.equal(country.error.code, 'invalid_usage')
    assert.equal(language.error.code, 'invalid_usage')
  })

  test('the shelves (#658): the top rated, and a list or an award outside the config is refused', async () => {
    const c = await connect(useFixture(), 'bruno')

    const top = await c.ok('browse_catalog', { topRated: true, sort: 'rating' })
    const list = await c.error('browse_catalog', { curatedList: 'Q1' })
    const award = await c.ok('browse_catalog', {
      award: 'Q179808',
      awardStatus: 'nominated',
    })

    // The fixture's two films with 25.000 votes and a rating.
    assert.deepEqual(ids(top), ['tt9000104', 'tt9003401'])
    assert.equal(list.error.code, 'invalid_usage')
    // The Palme d'Or is in the config: no film of the fixture has it.
    assert.equal(award.total, 0)
  })

  test("'unseen' is about the logged-in Dono when no Pessoa is named", async () => {
    const c = await connect(useFixture(), 'bruno')

    const all = await c.ok('browse_catalog', { limit: 60 })
    const unseen = await c.ok('browse_catalog', { seen: 'unseen', limit: 60 })
    const seen = await c.ok('browse_catalog', { seen: 'seen', limit: 60 })

    assert.ok(seen.total > 0)
    assert.equal(unseen.total + seen.total, all.total)
  })

  test('finds sagas and credits by name or id in the requested field', async () => {
    const c = await connect(useFixture())
    const saga = await c.ok('browse_catalog', {
      include: { sagas: ['Universo da Briga'] },
      exclude: { sagas: ['Q9016506'] },
    })
    assert.deepEqual(ids(saga), ['tt9053903'])
    const credits = await c.ok('browse_catalog', {
      include: { composers: ['Joana Brito'], studios: ['estudio aurora'] },
    })
    assert.deepEqual(ids(credits), ['tt9055801'])
    const unknown = await c.error('browse_catalog', {
      exclude: { studios: ['Joana Brito'] },
    })
    assert.equal(unknown.error.code, 'unknown_target')
    const ambiguous = await c.error('browse_catalog', {
      include: { sagas: ['Universo'] },
    })
    assert.equal(ambiguous.error.code, 'invalid_usage')
  })

  test('include and exclude take names, as the single fields do (#988)', async () => {
    const c = await connect(useFixture(), 'bruno')

    const all = await c.ok('browse_catalog', { limit: 60 })
    // Maré Baixa (102), a Romance of Brasil and Portugal, is Brasil's (#1155).
    const brasil = await c.ok('browse_catalog', { country: 'brasil' })
    const withoutBrasil = await c.ok('browse_catalog', {
      exclude: { countries: ['brasil'] },
      limit: 60,
    })
    const both = await c.ok('browse_catalog', {
      include: { countries: ['Brasil'], genres: ['romance'] },
    })
    const unknown = await c.error('browse_catalog', {
      exclude: { genres: ['Nada Disso'] },
    })

    assert.equal(withoutBrasil.total, all.total - brasil.total)
    assert.ok(!ids(withoutBrasil).includes('tt9000102'))
    assert.deepEqual(ids(both), ['tt9000102'])
    assert.equal(unknown.error.code, 'invalid_usage')
  })
})
