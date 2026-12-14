import { describe, expect, test, onTestFinished } from 'vite-plus/test'
import {
  consult,
  filmReason,
  personCreate,
  personReport,
  personState,
  recommendSession,
  recordFeedback,
  type Recommendation,
  answerPairwise,
  makeEngine,
  personRate,
  recommend,
  decidePairwise,
  pairwiseQuestions,
  type Vars,
} from '../../src/index.ts'
import { useFixture, type Fixture, ROOT } from '../fixture.ts'
import {
  engineRecommendation,
  film,
  weightsWith,
  tasteWeights,
} from './support.ts'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { titledCatalog } from '../titled-catalog.ts'

// Neighbors

// `tests/test_vizinhanca.py`: MovieLens item-item neighbourhood, "das N
// pessoas que deram 4 ou mais a X, P% fizeram o mesmo com Y". In the fixture (`vizinhos`),
// films 1001 to 1005 link to Bruno's and Iara's Notas only through it.

const all = (fixture: Fixture, ...attendees: string[]) =>
  engineRecommendation(fixture, {
    attendees: attendees.length > 0 ? attendees : ['dono'],
    count: 50,
  })

const reviews = (out: Recommendation, title: string, person = 'bruno') =>
  (film(out, title).evidence[person] ?? []).filter((e) => e.kind === 'review')

const one = (out: Recommendation, title: string, person = 'bruno') => {
  const found = reviews(out, title, person)
  expect(found).toHaveLength(1)
  return found[0]
}

describe('the neighbourhood path', () => {
  test('a large base and a high share give strong Evidence', async () => {
    const fixture = useFixture()
    const e = one(await all(fixture), 'A Casa das Marés')

    expect(e?.text).toBe(
      'deu 10 de 10 a O Farol de Areia (2012); das 3.104 pessoas que deram 8 ou mais a ele, 64% fizeram o mesmo com este',
    )
    expect([e?.strength, e?.source, e?.date]).toEqual([
      'strong',
      'MovieLens ml-32m',
      '2023-10-13',
    ])
    // Strong, ×0.8156 for the 5 of 2025-06-01 (a half-life of 5 years).
    expect(e?.contribution).toBe(0.8156)
    const ids = await fixture.ok(
      consult("SELECT fato_id FROM vizinhos WHERE vizinho_id = 'tt9001001'"),
    )
    expect(ids.rows.map(([id]) => id)).toContain(e?.factId)
  })

  test('a smaller base and share give moderate or weak Evidence', async () => {
    const out = await all(useFixture())

    const moderate = one(out, 'Segunda Chamada')
    const weak = one(out, 'O Mapa Rasgado')
    // Both from the 4.5 of 2024-02-10, which keeps ×0.6805.
    expect([moderate?.strength, moderate?.contribution]).toEqual([
      'moderate',
      0.4083,
    ])
    expect(
      moderate?.text.endsWith(
        'das 250 pessoas que deram 8 ou mais a ele, 44% fizeram o mesmo com este',
      ),
    ).toBe(true)
    expect([weak?.strength, weak?.contribution]).toEqual(['weak', 0.2042])
  })

  test('a neighbourhood below the floor is no Evidence', async () => {
    const out = await all(useFixture())

    // A Casa das Marés is also next to Cidade de Vidro, but only 20% of 600;
    // O Mapa Rasgado is next to O Farol de Areia with 80%, of a base of 25.
    expect(one(out, 'A Casa das Marés')?.text).toContain('O Farol de Areia')
    expect(one(out, 'O Mapa Rasgado')?.text).toContain('Maré Baixa')
  })
})

describe('the neighbourhood path', () => {
  test('the neighbourhood is never stronger than the seed Nota', async () => {
    const out = await all(useFixture())

    // Both would be strong. Rio Abaixo got 3.5 (a weak seed); Fronteira got
    // 5 in 2019 (a strong seed: age does not lower a Nota's Força).
    expect(
      Object.fromEntries(
        reviews(out, 'Luz de Inverno').map((e) => [
          e.text.split('; das')[0],
          e.strength,
        ]),
      ),
    ).toEqual({
      'deu 7 de 10 a Rio Abaixo (2014)': 'weak',
      'deu 10 de 10 a Fronteira (2008)': 'strong',
    })
  })

  test("the seed Nota's Decaimento scales the neighbourhood's weight", async () => {
    const out = await all(useFixture())

    // A half-life of 5 years: the 3.5 of 2023-03-03 keeps ×0.5972 of the
    // weak 0.3, the 5 of 2019-01-10 ×0.3363 of the strong 1.
    expect(
      Object.fromEntries(
        reviews(out, 'Luz de Inverno').map((e) => [
          e.text.split('; das')[0],
          e.contribution,
        ]),
      ),
    ).toEqual({
      'deu 7 de 10 a Rio Abaixo (2014)': 0.1792,
      'deu 10 de 10 a Fronteira (2008)': 0.3363,
    })
  })

  test("a Feedback Nota raises the neighbourhood's strength", async () => {
    const fixture = useFixture()
    const opened = await fixture.ok(
      recommendSession({ attendees: ['dono'], count: 50 }),
    )
    await fixture.ok(
      recordFeedback({
        session: opened.session.id,
        film: 'Rio Abaixo',
        ratings: ['dono=3,5'],
      }),
    )

    const [e] = reviews(await all(fixture), 'Luz de Inverno').filter((x) =>
      x.text.startsWith('deu 7 de 10 a Rio Abaixo'),
    )
    expect(e?.strength).toBe('moderate')
    // A Nota under 8 of 10 that the ruler reads for her says so, and the
    // share does not say "o mesmo" of what she did not do (#272).
    expect(e?.text).toBe(
      'deu 7 de 10 a Rio Abaixo (2014), uma das notas mais altas que dá; das 900 pessoas que deram 8 ou mais a ele, 70% deram 8 ou mais a este',
    )
  })

  test('the content path says the same of a Nota under 8 of 10 she rates high, and the Motivo reads both', async () => {
    const fixture = useFixture()
    const opened = await fixture.ok(
      recommendSession({ attendees: ['dono'], count: 50 }),
    )
    await fixture.ok(
      recordFeedback({
        session: opened.session.id,
        film: 'Rio Abaixo',
        ratings: ['dono=3,5'],
      }),
    )
    const out = await all(fixture)

    const content = (film(out, 'Vento Norte').evidence['bruno'] ?? []).find(
      (e) => e.text.startsWith('deu 7 de 10 a Rio Abaixo'),
    )
    expect(content?.text).toBe(
      'deu 7 de 10 a Rio Abaixo (2014), uma das notas mais altas que dá, também de Marta Quintal',
    )
    const [neighbour] = reviews(out, 'Luz de Inverno').filter((x) =>
      x.text.startsWith('deu 7 de 10 a Rio Abaixo'),
    )
    expect(
      [content, neighbour].map((line) =>
        filmReason({ bruno: line === undefined ? [] : [line] }),
      ),
    ).toEqual([
      { kind: 'entity', name: 'Marta Quintal', people: ['bruno'] },
      { kind: 'film', name: 'Rio Abaixo (2014)', people: ['bruno'] },
    ])
  })

  test('a weak seed under 8 of 10 says the share whole, with no qualifier', async () => {
    const [e] = reviews(await all(useFixture()), 'Luz de Inverno').filter((x) =>
      x.text.startsWith('deu 7 de 10 a Rio Abaixo'),
    )
    expect(e?.text).toBe(
      'deu 7 de 10 a Rio Abaixo (2014); das 900 pessoas que deram 8 ou mais a ele, 70% deram 8 ou mais a este',
    )
  })
})

describe('the neighbourhood path', () => {
  const anaSays = async (fixture: Fixture, how: 'states' | 'reports') => {
    await fixture.ok(personCreate({ name: 'Ana', slug: 'ana' }))
    const said = {
      person: 'ana',
      text: 'ama O Farol',
      target: 'tt9000101',
      reaction: 'love',
    } as const
    if (how === 'states') await fixture.ok(personState(said))
    else await fixture.ok(personReport(said))
  }

  test('a rating against is no seed', async () => {
    // Bruno gave 1 to Barulho, and 70% of whoever gave 4+ to Barulho gave
    // 4+ to Ruído Branco.
    const texts = reviews(await all(useFixture()), 'Ruído Branco').map(
      (e) => e.text,
    )

    expect(texts).toHaveLength(1)
    expect(texts[0]?.startsWith('deu 10 de 10 a Fronteira (2008)')).toBe(true)
  })

  test('it holds for each Presente with her own Notas', async () => {
    const e = one(
      await all(useFixture(), 'dono', 'iara'),
      'Ruído Branco',
      'iara',
    )

    expect(e?.text).toBe(
      'deu 8 de 10 a Fronteira (2008); das 150 pessoas que deram 8 ou mais a ele, 42% fizeram o mesmo com este',
    )
    expect(e?.strength).toBe('moderate')
  })

  test('a stated rating is a seed, with the stated wording and ruler', async () => {
    const fixture = useFixture()
    await anaSays(fixture, 'states')

    const e = one(await all(fixture, 'ana'), 'A Casa das Marés', 'ana')
    expect(e?.text).toBe(
      'disse que ama O Farol de Areia (2012); das 3.104 pessoas que deram 8 ou mais a ele, 64% fizeram o mesmo com este',
    )
    expect(e?.strength).toBe('strong')
  })
})

describe('the neighbourhood path', () => {
  const anaSays = async (fixture: Fixture, how: 'states' | 'reports') => {
    await fixture.ok(personCreate({ name: 'Ana', slug: 'ana' }))
    const said = {
      person: 'ana',
      text: 'ama O Farol',
      target: 'tt9000101',
      reaction: 'love',
    } as const
    if (how === 'states') await fixture.ok(personState(said))
    else await fixture.ok(personReport(said))
  }

  test('a Relato that she loves a film is a seed one level below', async () => {
    const fixture = useFixture()
    await anaSays(fixture, 'reports')

    const e = one(await all(fixture, 'ana'), 'A Casa das Marés', 'ana')
    expect(
      e?.text.startsWith(
        'segundo o Dono, ama O Farol de Areia (2012); das 3.104 pessoas',
      ),
    ).toBe(true)
    expect(e?.strength).toBe('moderate')
  })

  test("a share exactly at the ruler's limit already has the strength", async () => {
    const out = await all(useFixture())

    // Of 600 who gave 4+ to Cidade de Vidro, 240 (40%) and 150 (25%).
    const moderate = one(out, 'Porto Seguro')
    const weak = one(out, 'Canal Fundo')
    expect(moderate?.strength).toBe('moderate')
    expect(
      moderate?.text.endsWith(
        'das 600 pessoas que deram 8 ou mais a ele, 40% fizeram o mesmo com este',
      ),
    ).toBe(true)
    expect(weak?.strength).toBe('weak')
    expect(
      weak?.text.endsWith(
        'das 600 pessoas que deram 8 ou mais a ele, 25% fizeram o mesmo com este',
      ),
    ).toBe(true)
  })
})

describe('the neighbourhood path reads the lift (#519)', () => {
  // Of 600 who gave 4+ to Sala de Espera, 240 (40%) also gave it to
  // Arrasa-Quarteirão and to Sessão da Meia-Noite. 40% of everyone who
  // rated Arrasa-Quarteirão gave it 4+ (lift 1.0); 16% of those who rated
  // Sessão da Meia-Noite did (lift 2.5).
  const anaLoves = async (fixture: Fixture) => {
    await fixture.ok(personCreate({ name: 'Ana', slug: 'ana' }))
    await fixture.ok(
      personState({
        person: 'ana',
        text: 'ama Sala de Espera',
        target: 'tt9051901',
        reaction: 'love',
      }),
    )
    // The three have 900 votes: Candidates only here, so the recorded
    // outputs stay; every Candidate, so the blockbuster cannot fall off.
    return engineRecommendation(
      fixture,
      { attendees: ['ana'], count: 200 },
      weightsWith(fixture, 'min_votes = 1000', 'min_votes = 900'),
    )
  }

  test('the niche film gets strong Evidence and the blockbuster with the same share none', async () => {
    const out = await anaLoves(useFixture())

    const niche = one(out, 'Sessão da Meia-Noite', 'ana')
    expect(niche?.strength).toBe('strong')
    // The line keeps the share; only the Força reads the lift.
    expect(niche?.text).toBe(
      'disse que ama Sala de Espera (2016); das 600 pessoas que deram 8 ou mais a ele, 40% fizeram o mesmo com este',
    )
    expect(reviews(out, 'Arrasa-Quarteirão', 'ana')).toEqual([])
  })
})

// Taste neighbors

// The taste neighbours (#174): the MovieLens users of the fixture's sample
// (`notas_gosto_movielens.csv`) closest to a Pessoa by the percentiles of
// the films they share, and what they gave a Candidate. Users 10, 20 and 30
// rate Bruno's films as he does, user 40 the other way round, user 50
// shares only 2 of his films, and user 60 shares 4, against him only on his
// oldest Nota. All of them rated Pequenos Milagres (601)
// and Deserto Branco (701), where Bruno has no Fact. Nobody shares the
// default minimum of 10 films with him, so the other tests do not see them.

const bruno = (fixture: Fixture, vars: Vars) =>
  engineRecommendation(fixture, { attendees: ['bruno'], count: 50 }, vars)

const neighbours = (out: Recommendation, title: string) =>
  (film(out, title).evidence['bruno'] ?? []).filter((e) =>
    e.text.includes('gosto parecido'),
  )

describe('the taste neighbours path', () => {
  test('an engine that ranked before reads a new Nota as a fresh one does (#1084)', async () => {
    const fixture = useFixture()
    const vars = tasteWeights(fixture, 3, 5)
    // The neighbourhood is kept by the database file, for every pooled
    // connection, under her Notas: one more Nota is another.
    const engine = makeEngine({ ...fixture.vars, ...vars })
    onTestFinished(() => engine.dispose())
    const request = recommend({ attendees: ['bruno'], count: 50 })
    const ranked = async () => {
      const out = await engine.run(request)
      if (out.exitCode !== 0) throw new Error(JSON.stringify(out))
      return JSON.parse(JSON.stringify(out.output)) as Recommendation
    }
    const before = await ranked()
    // Deserto Branco (701), which his neighbours disliked: 10 of 10.
    const rated = await engine.run(
      personRate({
        person: 'bruno',
        ratings: [{ film: 'tt9000701', rating: 10 }],
      }),
    )
    expect(rated.exitCode).toBe(0)

    const after = await ranked()
    expect(after).not.toEqual(before)
    expect(after).toEqual(await bruno(fixture, vars))
  })

  test('the closest neighbours speak for the film they liked', async () => {
    const fixture = useFixture()
    // No Decaimento, for the worked contribution below.
    const out = await bruno(
      fixture,
      weightsWith(fixture, 'k = 50\nmin_shared = 10', 'k = 3\nmin_shared = 5', [
        ['floor = 0.25', 'floor = 1.0'],
      ]),
    )

    const [e] = neighbours(out, 'Pequenos Milagres')
    // Users 10, 20 and 30 gave it 5, 4,5 and 5; user 40, who rates the
    // other way round, is not among the 3 closest.
    expect(e?.text).toBe(
      '3 pessoas de gosto parecido deram 9,7 de 10 em média a este filme',
    )
    expect([e?.strength, e?.kind, e?.source, e?.date]).toEqual([
      'weak',
      'review',
      'MovieLens ml-32m',
      '2023-10-13',
    ])
    // Their mean percentile is 0,817: weight × 2 × (0,817 − 0,5), weak.
    expect(e?.contribution).toBeCloseTo(0.3 * 2 * (0.8167 - 0.5), 3)
  })

  test('and against the film they disliked', async () => {
    const fixture = useFixture()
    const out = await bruno(fixture, tasteWeights(fixture, 3, 5))

    const [e] = neighbours(out, 'Deserto Branco')
    expect(e?.text).toBe(
      '3 pessoas de gosto parecido deram 3 de 10 em média a este filme',
    )
    expect(e?.contribution).toBeLessThan(0)
  })

  test('with more neighbours, farther ones count too', async () => {
    const fixture = useFixture()
    const out = await bruno(fixture, tasteWeights(fixture, 4, 5))

    expect(neighbours(out, 'Pequenos Milagres')[0]?.text).toBe(
      '4 pessoas de gosto parecido deram 7,8 de 10 em média a este filme',
    )
  })

  test('a user who shares too few films is no neighbour', async () => {
    const fixture = useFixture()
    // With 2 films shared, user 50 (who gave Pequenos Milagres 1) is the
    // fifth neighbour; with 3 or more, he is out.
    const out = await bruno(fixture, tasteWeights(fixture, 5, 3))

    expect(neighbours(out, 'Pequenos Milagres')[0]?.text).toMatch(/^4 pessoas/)
  })
})

describe('the taste neighbours path', () => {
  test('a Nota from a pairwise answer does not choose the neighbours', async () => {
    const fixture = useFixture()
    // User 50 shares 2 of Bruno's films, one short of the minimum.
    const weights = tasteWeights(fixture, 5, 3)
    const before = await bruno(fixture, weights)
    expect(neighbours(before, 'Pequenos Milagres')[0]?.text).toMatch(
      /^4 pessoas/,
    )
    // Bruno prefers Pequenos Milagres, which every sample user rated, in a
    // pair; the Dono records it as a Nota of 3,5. It would be the third
    // film user 50 shares with him.
    const { session } = await fixture.ok(
      recommendSession({ attendees: ['bruno'], count: 2 }),
      {},
      { owner: 'bruno' },
    )
    const { pairs } = await fixture.ok(
      pairwiseQuestions({ session: session.id, person: 'bruno' }),
    )
    const pair = pairs.find((p) => p.some((f) => f.id === 'tt9000601'))!
    await fixture.ok(
      answerPairwise({
        session: session.id,
        person: 'bruno',
        films: [pair[0].id, pair[1].id],
        choice: 'tt9000601',
      }),
      {},
      { owner: 'bruno' },
    )
    await fixture.ok(
      decidePairwise({ session: session.id, person: 'bruno', record: true }),
      {},
      { owner: 'bruno' },
    )

    const after = await bruno(fixture, weights)
    expect(film(after, 'Pequenos Milagres').predictedRating).toEqual(
      film(before, 'Pequenos Milagres').predictedRating,
    )
    expect(neighbours(after, 'Pequenos Milagres')[0]?.text).toMatch(
      /^4 pessoas/,
    )
  })
})

describe('the taste neighbours path', () => {
  test('fades with the age of her Notas the match rests on, like a Nota seed', async () => {
    const fixture = useFixture()
    const weights = tasteWeights(fixture, 3, 5)
    const now = neighbours(await bruno(fixture, weights), 'Pequenos Milagres')
    const later = neighbours(
      await bruno(fixture, { ...weights, FILMES_HOJE: '2036-11-20' }),
      'Pequenos Milagres',
    )

    expect(later.map((e) => [e.text, e.strength])).toEqual(
      now.map((e) => [e.text, e.strength]),
    )
    expect(later[0]!.contribution).toBeGreaterThan(0)
    expect(later[0]!.contribution).toBeLessThan(now[0]!.contribution)
  })

  test('her recent Notas weigh more than her old ones in choosing them', async () => {
    const fixture = useFixture()
    // User 60 shares 4 of Bruno's films: the three recent ones as he rated
    // them, and Fronteira (401), rated 5 by Bruno in 2019, the other way
    // round. He gave Deserto Branco a 3.
    const choose = (floor: string) =>
      bruno(
        fixture,
        weightsWith(
          fixture,
          'k = 50\nmin_shared = 10',
          'k = 3\nmin_shared = 4',
          [['floor = 0.25', floor]],
        ),
      )
    const evenly = neighbours(await choose('floor = 1.0'), 'Deserto Branco')
    const byAge = neighbours(await choose('floor = 0.25'), 'Deserto Branco')

    // Every Nota counting the same, 401 keeps him out: 10, 20 and 30.
    expect(evenly[0]?.text).toBe(
      '3 pessoas de gosto parecido deram 3 de 10 em média a este filme',
    )
    // With the old Nota faded, he takes user 10's place: 20, 30 and 60
    // gave it 1,5, 2 and 3.
    expect(byAge[0]?.text).toBe(
      '3 pessoas de gosto parecido deram 4,3 de 10 em média a este filme',
    )
  })

  test('below the minimum of films shared, there is no neighbour', async () => {
    const fixture = useFixture()
    const out = await bruno(fixture, {})

    expect(neighbours(out, 'Pequenos Milagres')).toEqual([])
    expect(film(out, 'Pequenos Milagres').predictedRating).toBeUndefined()
  })
})

describe('the predicted rating', () => {
  test('is the neighbours’ percentile read back on her scale, from 1 to 10', async () => {
    const fixture = useFixture()
    // Without the calibration (#210): with this many films toward no
    // correction, the fit on his Notas weighs nothing.
    const out = await bruno(
      fixture,
      weightsWith(fixture, 'k = 50\nmin_shared = 10', 'k = 3\nmin_shared = 5', [
        ['pseudo_count = 20', 'pseudo_count = 1e12'],
      ]),
    )

    // 0,817 lies between the population's 4 (0,77) and 4,5 (0,92): 4,16.
    const predicted = film(out, 'Pequenos Milagres').predictedRating?.['bruno']
    expect(predicted?.value).toBeCloseTo(8.31, 2)
    expect(predicted?.raw).toBeCloseTo(8.31, 2)
    expect(predicted?.raters).toBe(3)
    // Each neighbour's percentile read on her scale: 8,53, 7,61 and 8,87.
    expect(predicted?.deviation).toBeCloseTo(0.53, 2)
    expect(
      film(out, 'Deserto Branco').predictedRating?.['bruno']?.value,
    ).toBeLessThan(5)
  })

  test('reads how far the Calibração misses her own Notas into the confidence (#1723)', async () => {
    const fixture = useFixture()
    const vars = tasteWeights(fixture, 3, 5, 10)
    // Bruno's 4 and 4,5 become 5: 8 of his 11 Notas, so 5 is his 0,64, and
    // every neighbour's reading of Pequenos Milagres lies above it.
    const fives = ['tt9000102', 'tt9000103', 'tt9000201', 'tt9000202']
    const more = ['tt9000301', 'tt9000402']
    await fixture.ok(
      personRate({
        person: 'bruno',
        ratings: [...fives, ...more].map((film) => ({ film, rating: 10 })),
      }),
      vars,
    )
    const out = await bruno(fixture, vars)

    const predicted = film(out, 'Pequenos Milagres').predictedRating?.['bruno']
    // The three readings all land on his highest Nota: no spread among
    // them, which alone read 0,92 (√((3 × 0² + 2²) / 4) / √3 = 0,577).
    expect(predicted?.value).toBe(10)
    expect(predicted?.deviation).toBe(0)
    // The line misses his own Notas, and that error stays with him.
    expect(predicted?.residual).toBeGreaterThan(0.5)
    expect(predicted?.confidence).toBeLessThan(0.92)
  })

  test('is read on her own Notas once she has enough of them', async () => {
    const fixture = useFixture()
    // Bruno's 11 Notas are his scale: 4,5 is his 0,73 and 5 his 0,91, so
    // the same 0,817 is a 4,75, before the calibration.
    const out = await bruno(fixture, tasteWeights(fixture, 3, 5, 10))

    expect(
      film(out, 'Pequenos Milagres').predictedRating?.['bruno']?.raw,
    ).toBeCloseTo(9.49, 2)
  })

  test('is absent for a Presente with no neighbour', async () => {
    const fixture = useFixture()
    const out = await engineRecommendation(
      fixture,
      { attendees: ['bruno', 'teo'], count: 50 },
      tasteWeights(fixture, 3, 5),
    )

    expect(
      Object.keys(film(out, 'Pequenos Milagres').predictedRating ?? {}),
    ).toEqual(['bruno'])
  })
})

// Tmdb recommendations

const catalogFile = (file: string) =>
  readFileSync(join(ROOT, 'tests/fixture/catalogo', file), 'utf8')

const tmdbRecommendationsReviews = (out: Recommendation, title: string) =>
  (film(out, title).evidence.bruno ?? []).filter((e) => e.kind === 'review')

describe('TMDB recommendation fallback', () => {
  test('a recent film without MovieLens neighbours gives a weak Evidence', async () => {
    const fixture = useFixture()
    await fixture.ok(
      personRate({
        person: 'bruno',
        ratings: [{ film: 'tt9000104', rating: 9 }],
      }),
    )

    const out = await engineRecommendation(fixture, {
      attendees: ['bruno'],
      count: 50,
    })
    const [e] = tmdbRecommendationsReviews(out, 'Obra-Prima')

    expect([e?.text, e?.strength, e?.kind, e?.source, e?.date]).toEqual([
      'deu 9 de 10 a As Horas Lentas (2021); o TMDB recomenda este a quem viu As Horas Lentas (2021)',
      'weak',
      'review',
      'TMDB',
      '2026-12-10',
    ])
    expect(e?.contribution).toBe(0.3)
  })

  test('a seed with no year gives the line without one', async () => {
    const fixture = useFixture()
    // Sem Ano: in the Catálogo with no year, below the Candidato floor,
    // and recommending Obra-Prima; neither has a MovieLens neighbour row.
    const vars = await titledCatalog(fixture, {
      files: {
        'filmes.csv':
          catalogFile('filmes.csv') + 'tt9140601,Sem Ano,,90,500,,film,\n',
        'recomendacoes_tmdb.csv':
          catalogFile('recomendacoes_tmdb.csv') +
          'tt9140601,tt9005605,1,TMDB,2026-12-10\n',
      },
    })
    await fixture.ok(
      personRate({
        person: 'bruno',
        ratings: [{ film: 'tt9140601', rating: 9 }],
      }),
      vars,
    )

    const out = await engineRecommendation(
      fixture,
      { attendees: ['bruno'], count: 50 },
      vars,
    )

    expect(
      tmdbRecommendationsReviews(out, 'Obra-Prima').map((e) => e.text),
    ).toEqual([
      'deu 9 de 10 a Sem Ano; o TMDB recomenda este a quem viu Sem Ano',
    ])
  })

  test('a seed with MovieLens neighbours ignores its TMDB recommendations', async () => {
    const out = await engineRecommendation(useFixture(), {
      attendees: ['bruno'],
      count: 50,
    })

    expect(
      tmdbRecommendationsReviews(out, 'As Horas Lentas').filter(
        (e) => e.source === 'TMDB',
      ),
    ).toEqual([])
  })

  test('a recommended film with MovieLens neighbours gets no TMDB Evidence', async () => {
    const fixture = useFixture()
    await fixture.ok(
      personRate({
        person: 'bruno',
        ratings: [{ film: 'tt9000104', rating: 9 }],
      }),
    )

    const out = await engineRecommendation(fixture, {
      attendees: ['bruno'],
      count: 50,
    })

    expect(
      tmdbRecommendationsReviews(out, 'A Casa das Marés').filter(
        (e) => e.source === 'TMDB',
      ),
    ).toEqual([])
  })

  test('the Parecença uses a rank-weighted TMDB recommendation', async () => {
    const fixture = useFixture()
    await fixture.ok(
      personRate({
        person: 'bruno',
        ratings: [{ film: 'tt9000104', rating: 9 }],
      }),
    )

    const out = await engineRecommendation(fixture, {
      attendees: ['bruno'],
      similar: ['tt9000104'],
      count: 50,
    })

    expect(
      film(out, 'Obra-Prima').filmLines.map((line) => line.text),
    ).toContain('parecido com As Horas Lentas: recomendado pelo TMDB')
  })
  test('the rebuild lists every film on either side of vizinhos once, for the guard to look up', () => {
    const fixture = useFixture()
    const db = new DatabaseSync(fixture.database, { readOnly: true })
    const ids = (sql: string) =>
      db
        .prepare(sql)
        .all()
        .map((row) => String(row['filme_id']))
    const listed = ids(
      'SELECT filme_id FROM filmes_na_vizinhanca ORDER BY filme_id',
    )
    const both = ids(
      'SELECT filme_id FROM vizinhos UNION SELECT vizinho_id FROM vizinhos ORDER BY filme_id',
    )
    db.close()
    expect(listed.length).toBeGreaterThan(0)
    expect(listed).toEqual(both)
  })
})
