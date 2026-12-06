// The Lançamentos (#640): TMDB's now playing and upcoming in Brazil, from
// 30 days before `Today` (2026-11-20) to 90 days after it. The recordings
// `lancamentos-*-BR` list Pequenos Milagres (64001, tt9000601) and Deserto
// Branco (64004, tt9000701), in the Catálogo; Ventania (64002), in both
// lists and outside the Catálogo; Fora da Janela (64003), a day before the
// window; and Longe Demais (64005), after it.

import { describe, expect, test } from 'vite-plus/test'
import { recommend, releases } from '../src/index.ts'
import { useFixture } from './fixture.ts'
import { tasteWeights } from './recommendation/support.ts'
import { RECORDED } from './sources/support.ts'

describe('releases', () => {
  test('lists the window around Today by date, the Catálogo films with their tconst', async () => {
    const out = await useFixture().ok(releases({}), RECORDED)

    expect(out.warnings).toEqual([])
    expect(out.items).toEqual([
      {
        tmdbId: 64001,
        filmId: 'tt9000601',
        title: 'Pequenos Milagres',
        date: '2026-11-12',
        kind: 'cinema',
        poster: 'https://image.tmdb.org/t/p/w185/pEqUeNoS64001.jpg',
        predicted: null,
      },
      {
        tmdbId: 64002,
        filmId: null,
        title: 'Ventania',
        date: '2026-11-19',
        kind: 'cinema',
        poster: null,
        predicted: null,
      },
      {
        tmdbId: 64004,
        filmId: 'tt9000701',
        title: 'Deserto Branco',
        date: '2026-12-10',
        kind: 'cinema',
        poster: 'https://image.tmdb.org/t/p/w185/dEsErTo64004.jpg',
        predicted: null,
      },
    ])
  })

  test('narrows the window with from and to, never past it', async () => {
    const out = await useFixture().ok(
      releases({ from: '2026-01-01', to: '2026-11-30' }),
      RECORDED,
    )

    expect(out.items.map((item) => item.tmdbId)).toEqual([64001, 64002])
  })

  test("gives the viewer's Nota prevista, the Recomendação's, and sorts by it", async () => {
    const fixture = useFixture()
    const vars = { ...RECORDED, ...tasteWeights(fixture, 3, 5) }

    const out = await fixture.ok(
      releases({ viewer: 'bruno', sort: 'predicted' }),
      vars,
    )
    const recommendation = await fixture.ok(
      recommend({ attendees: ['bruno'], count: 50 }),
      vars,
    )

    const predicted = (id: string) =>
      recommendation.films.find((f) => f.id === id)?.predictedRating?.['bruno']
        ?.value
    // Pequenos Milagres is well above 5 for him, Deserto Branco below it;
    // Ventania, outside the Catálogo, has none and goes last.
    expect(out.items.map((item) => [item.tmdbId, item.predicted])).toEqual([
      [64001, predicted('tt9000601')],
      [64004, predicted('tt9000701')],
      [64002, null],
    ])
    expect(predicted('tt9000601')).toBeGreaterThan(8)
  })

  test('without the TMDB key, a warning and an empty list', async () => {
    const out = await useFixture().ok(releases({ viewer: 'bruno' }), {
      ...RECORDED,
      FILMES_TMDB_CHAVE: undefined,
    })

    expect(out.items).toEqual([])
    expect(out.warnings).toEqual([
      'TMDB sem chave de API (defina FILMES_TMDB_CHAVE); a lista de Lançamentos sai vazia',
    ])
  })

  test('an unknown viewer is the engine refusal', async () => {
    const outcome = await useFixture().run(
      releases({ viewer: 'ninguem' }),
      RECORDED,
    )

    expect(outcome.exitCode).toBe(1)
  })
})
