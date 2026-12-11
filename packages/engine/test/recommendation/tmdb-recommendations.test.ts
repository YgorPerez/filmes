import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { describe, expect, test } from 'vite-plus/test'
import { personRate, type Recommendation } from '../../src/index.ts'
import { ROOT, useFixture } from '../fixture.ts'
import { titledCatalog } from '../titled-catalog.ts'
import { engineRecommendation, film } from './support.ts'

const catalogFile = (file: string) =>
  readFileSync(join(ROOT, 'tests/fixture/catalogo', file), 'utf8')

const reviews = (out: Recommendation, title: string) =>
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
    const [e] = reviews(out, 'Obra-Prima')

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

    expect(reviews(out, 'Obra-Prima').map((e) => e.text)).toEqual([
      'deu 9 de 10 a Sem Ano; o TMDB recomenda este a quem viu Sem Ano',
    ])
  })

  test('a seed with MovieLens neighbours ignores its TMDB recommendations', async () => {
    const out = await engineRecommendation(useFixture(), {
      attendees: ['bruno'],
      count: 50,
    })

    expect(
      reviews(out, 'As Horas Lentas').filter((e) => e.source === 'TMDB'),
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
      reviews(out, 'A Casa das Marés').filter((e) => e.source === 'TMDB'),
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
