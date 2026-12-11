import { describe, expect, test } from 'vite-plus/test'
import { personRate, type Recommendation } from '../../src/index.ts'
import { useFixture } from '../fixture.ts'
import { engineRecommendation, film } from './support.ts'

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
})
