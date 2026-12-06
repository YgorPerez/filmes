// The crowd section of the Estatísticas (#616, map #586): her Escala's
// Notas on 1 to 10 against each film's IMDb rating. The differences are
// counted by hand in tests/fixture/LEIAME.md ("Estatísticas").
import { describe, expect, test } from 'vite-plus/test'
import { personCreate, personRate, personStats } from '../../src/index.ts'
import { useFixture } from '../fixture.ts'

const AUTHOR = { name: 'Dono', email: 'dono@example.org' }

describe('personStats crowd', () => {
  test('her Notas against the IMDb rating; a film without one is out', async () => {
    const fixture = useFixture()
    await fixture.ok(personCreate({ name: 'Olga' }))
    await fixture.ok(
      personRate({
        person: 'olga',
        ratings: [
          { film: 'tt9000104', rating: 9 }, // IMDb 7,4: +1,6
          { film: 'tt9003401', rating: 4 }, // IMDb 6,5: −2,5
          { film: 'tt9005605', rating: 10 }, // IMDb 8,5: +1,5
          { film: 'tt9006714', rating: 6 }, // IMDb 6,5: −0,5
          { film: 'tt9000101', rating: 8 }, // no IMDb rating
        ],
        author: AUTHOR,
      }),
    )

    const { crowd } = await fixture.ok(
      personStats({ person: 'olga', period: 'all' }),
    )

    expect(crowd.count).toBe(4)
    // (1,6 − 2,5 + 1,5 − 0,5) / 4.
    expect(crowd.mean).toBeCloseTo(0.025)
    expect(crowd.shareAbove).toBe(0.5)
    expect(crowd.mostAbove).toEqual([
      {
        film: 'tt9000104',
        title: 'As Horas Lentas',
        year: 2021,
        rating: 9,
        imdb: 7.4,
        difference: 1.6,
      },
      {
        film: 'tt9005605',
        title: 'Obra-Prima',
        year: 2014,
        rating: 10,
        imdb: 8.5,
        difference: 1.5,
      },
    ])
    expect(crowd.mostBelow.map((f) => [f.film, f.difference])).toEqual([
      ['tt9003401', -2.5],
      ['tt9006714', -0.5],
    ])
  })

  test('without a rated film that has an IMDb rating, the section is empty', async () => {
    const fixture = useFixture()

    // Bruno's 11 rated films have no IMDb rating in the fixture.
    const { crowd } = await fixture.ok(
      personStats({ person: 'bruno', period: 'all' }),
    )

    expect(crowd).toEqual({
      count: 0,
      mean: null,
      shareAbove: null,
      mostAbove: [],
      mostBelow: [],
    })
  })
})
