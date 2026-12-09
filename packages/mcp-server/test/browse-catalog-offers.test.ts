// `browse_catalog`'s offer types and year shortcuts (#1177): with a
// service, the offers that count, and "este ano" or "ano passado" by the
// engine's Today. The recorded TMDB offers have As Horas Lentas to buy on
// Apple TV (2) and on Netflix (8) by subscription.
import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { useFixture } from '../../engine/test/fixture.ts'
import { RECORDINGS } from '../../engine/test/sources/support.ts'
import { connect } from './connect.ts'

const TMDB = { FILMES_TMDB_CHAVE: 'x', FILMES_GRAVACOES: RECORDINGS }

const ids = (page: { films: Array<{ id: string }> }) =>
  page.films.map((f) => f.id)

test('offerTypes says which offers of a service count', async () => {
  const c = await connect(useFixture(), 'bruno', TMDB)
  const apple = { include: { services: [2] } }

  const plain = await c.ok('browse_catalog', apple)
  const toBuy = await c.ok('browse_catalog', { ...apple, offerTypes: ['buy'] })
  const refused = await c.client.callTool({
    name: 'browse_catalog',
    arguments: { ...apple, offerTypes: ['pirate'] },
  })

  assert.deepEqual(ids(plain), [])
  assert.deepEqual(ids(toBuy), ['tt9000104'])
  assert.equal(refused.isError, true)
})

test('releaseYear is this year or the last, by Today', async () => {
  // The fixture has 2 films of 2023 and 4 of 2022.
  const c = await connect(useFixture(), 'bruno', { FILMES_HOJE: '2023-06-01' })

  const now = await c.ok('browse_catalog', { releaseYear: 'this' })
  const last = await c.ok('browse_catalog', { releaseYear: 'last' })

  assert.equal(now.total, 2)
  assert.equal(last.total, 4)
  assert.ok(last.films.every((film: { year: number }) => film.year === 2022))
})
