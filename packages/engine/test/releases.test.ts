// The Lançamentos (#640): TMDB's now playing and upcoming in Brazil, from
// 30 days before `Today` (2026-11-20) to 90 days after it. The recordings
// `lancamentos-*-BR` list Pequenos Milagres (64001, tt9000601) and Deserto
// Branco (64004, tt9000701), in the Catálogo; Ventania (64002), in both
// lists and outside the Catálogo; Fora da Janela (64003), a day before the
// window; and Longe Demais (64005), after it.

import { describe, expect, test } from 'vite-plus/test'
import {
  recommend,
  recordSeenBatch,
  releases,
  watchlistAdd,
} from '../src/index.ts'
import { useFixture } from './fixture.ts'
import { tasteWeights } from './recommendation/support.ts'
import { RECORDED } from './sources/support.ts'

describe('releases', () => {
  test('lists the window around Today by date, the Catálogo films with their tconst', async () => {
    const out = await useFixture().ok(releases({}), RECORDED)

    expect(out.warnings).toEqual([])
    expect(out.genres).toEqual([
      'Ação',
      'Drama',
      'Família',
      'Mistério',
      'Thriller',
    ])
    expect(out.outside).toBeUndefined()
    expect(out.items).toEqual([
      {
        tmdbId: 64001,
        filmId: 'tt9000601',
        title: 'Pequenos Milagres',
        date: '2026-11-12',
        kind: 'cinema',
        poster: 'https://image.tmdb.org/t/p/w185/pEqUeNoS64001.jpg',
        predicted: null,
        confidence: null,
        safe: null,
        genres: ['Drama', 'Família'],
      },
      {
        tmdbId: 64002,
        filmId: null,
        title: 'Ventania',
        date: '2026-11-19',
        kind: 'cinema',
        poster: null,
        predicted: null,
        confidence: null,
        safe: null,
        genres: ['Ação', 'Thriller'],
      },
      {
        tmdbId: 64004,
        filmId: 'tt9000701',
        title: 'Deserto Branco',
        date: '2026-12-10',
        kind: 'cinema',
        poster: 'https://image.tmdb.org/t/p/w185/dEsErTo64004.jpg',
        predicted: null,
        confidence: null,
        safe: null,
        genres: ['Drama', 'Mistério'],
      },
    ])
  })
})

describe('releases', () => {
  test('narrows the window with from and to, never past it', async () => {
    const out = await useFixture().ok(
      releases({ from: '2026-01-01', to: '2026-11-30' }),
      RECORDED,
    )

    expect(out.items.map((item) => item.tmdbId)).toEqual([64001, 64002])
  })
})

describe('releases by Nota prevista', () => {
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
    // 3 neighbours, deviation 0,82: √((3 × 0,82² + 2²) / 4) / √3 = 0,708
    // of standard error (#1702), and his Calibração misses him by 1,47
    // (#1723): √(0,708² + 1,47²) = 1,632 of error, erf(1 / (1,632 × √2))
    // = 0,46 of confidence and 8,84 − 1,63 = 7,21 of safe score.
    expect(out.items[0]).toMatchObject({ confidence: 0.46, safe: 7.21 })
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

// The filters of #1543. Today is 2026-11-20: Pequenos Milagres (Drama,
// Família) and Ventania (Ação, Thriller) are in cinemas, Deserto Branco
// (Drama, Mistério) is coming; Pequenos Milagres is on Netflix (8) by
// subscription, Deserto Branco only for rent on Apple TV (2).
describe('releases filters', () => {
  const ids = (out: { items: ReadonlyArray<{ tmdbId: number }> }) =>
    out.items.map((item) => item.tmdbId)

  test("Gênero keeps a release of any of TMDB's genres asked", async () => {
    const fixture = useFixture()

    expect(
      ids(
        await fixture.ok(releases({ genres: ['Mistério', 'Ação'] }), RECORDED),
      ),
    ).toEqual([64002, 64004])
  })

  test('Onde assistir: cinema is what is out by Today, a service is its subscription or free offer', async () => {
    const fixture = useFixture()
    const where = (w: ReadonlyArray<'cinema' | number>) =>
      fixture.ok(releases({ where: w }), RECORDED).then(ids)

    expect(await where(['cinema'])).toEqual([64001, 64002])
    expect(await where([8])).toEqual([64001])
    expect(await where([2])).toEqual([])
    expect(await where([2, 8])).toEqual([64001])
  })

  test('Já vi, Na minha lista and Nota prevista mínima drop the films outside the Catálogo and count them', async () => {
    const fixture = useFixture()
    const vars = { ...RECORDED, ...tasteWeights(fixture, 3, 5) }
    await fixture.ok(
      recordSeenBatch({ person: 'bruno', films: [{ film: 'tt9000701' }] }),
    )
    await fixture.ok(
      watchlistAdd({ person: 'bruno', film: 'tt9000601', addedBy: 'bruno' }),
    )
    const asked = (request: Parameters<typeof releases>[0]) =>
      fixture.ok(releases({ viewer: 'bruno', ...request }), vars)

    const seen = await asked({ seen: 'seen' })
    expect([ids(seen), seen.outside]).toEqual([[64004], 1])
    expect(ids(await asked({ seen: 'unseen' }))).toEqual([64001])
    expect(ids(await asked({ onWatchlist: true }))).toEqual([64001])
    const high = await asked({ minPredicted: 8 })
    expect([ids(high), high.outside]).toEqual([[64001], 1])
  })

  test('a genre, a place or a minimum outside the lists fails', async () => {
    const fixture = useFixture()

    for (const request of [
      { genres: ['Novela'] },
      { where: ['streaming' as 'cinema'] },
      { minPredicted: 9 as 8 },
    ])
      expect((await fixture.run(releases(request), RECORDED)).exitCode).toBe(2)
  })
})
