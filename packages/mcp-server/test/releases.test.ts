// `releases` (#640): the Lançamentos in Brazil around Today, from TMDB's
// recordings, with the logged-in Pessoa's Nota prevista unless the call
// names another viewer.
import assert from 'node:assert/strict'
import { describe, test } from 'vite-plus/test'
import { useFixture } from '../../engine/test/fixture.ts'
import { RECORDED } from '../../engine/test/sources/support.ts'
import { connect } from './connect.ts'

describe('releases', () => {
  test('lists the window by date, the Catálogo films with their tconst', async () => {
    const c = await connect(useFixture(), 'bruno', RECORDED)

    const out = await c.ok('releases', {})

    assert.deepEqual(
      out.items.map((item: { tmdbId: number; filmId: string | null }) => [
        item.tmdbId,
        item.filmId,
      ]),
      [
        [64001, 'tt9000601'],
        [64002, null],
        [64004, 'tt9000701'],
      ],
    )
    assert.deepEqual(out.warnings, [])
  })

  test('takes the filters (#1543): a genre and where to watch', async () => {
    const c = await connect(useFixture(), 'bruno', RECORDED)

    const out = await c.ok('releases', { genres: ['Drama'], where: ['cinema'] })

    assert.deepEqual(
      out.items.map((item: { tmdbId: number }) => item.tmdbId),
      [64001],
    )
  })

  test('without the TMDB key, an empty list and the warning', async () => {
    const c = await connect(useFixture(), 'bruno', {
      ...RECORDED,
      FILMES_TMDB_CHAVE: undefined,
    })

    const out = await c.ok('releases', { sort: 'predicted' })

    assert.deepEqual(out.items, [])
    assert.match(out.warnings[0], /Lançamentos sai vazia/)
  })
})
