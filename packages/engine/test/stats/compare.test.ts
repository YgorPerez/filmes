// The taste comparison of two Pessoas (#622, map #586): their
// Compatibilidade as her page gives it, the films both saw, the ones both
// rated high on her own Escala, and each one's spread, genres, decades and
// directors side by side.
//
// Every Pessoa of the fixture has fewer Notas than `[rating_percentile]
// min_ratings`, so each Nota is read on the MovieLens population: 3,5 is
// 0,59, 4 is 0,77, 4,5 is 0,92 and 5 is 0,98 (compatibility.test.ts).
import { describe, expect, test } from 'vite-plus/test'
import {
  compareStats,
  personCompatibility,
  personCreate,
  personSeen,
  personStats,
} from '../../src/index.ts'
import { useFixture } from '../fixture.ts'
import { weightsWith } from '../recommendation/support.ts'

const AUTHOR = { name: 'Dono', email: 'dono@example.org' }
const MIN_SHARED = 'min_shared = 10\nfilms = 3'
const LOW_MIN = 'min_shared = 2\nfilms = 3'

describe('compareStats', () => {
  test('the shared films and disagreements are the ones of her Compatibilidade', async () => {
    const fixture = useFixture()
    const weights = weightsWith(fixture, MIN_SHARED, LOW_MIN)

    const compared = await fixture.ok(
      compareStats({ a: 'bruno', b: 'quim' }),
      weights,
    )
    const { others } = await fixture.ok(
      personCompatibility({ person: 'bruno' }),
      weights,
    )

    const quim = others.find((o) => o.person === 'quim')
    expect(compared.minShared).toBe(2)
    expect(compared.shared).toBe(quim?.shared)
    expect(compared.agreement).toBe(quim?.agreement)
    expect(compared.disagreements).toEqual(quim?.diverge)
  })

  test('both rated high: each Nota in the top 30% of her own Escala', async () => {
    const fixture = useFixture()

    const compared = await fixture.ok(compareStats({ a: 'bruno', b: 'quim' }))

    // Ponte Aérea: 4,5 (0,92) and 5 (0,98). Maré Baixa is 3,5 for Quim
    // (0,59), Fronteira 2, Barulho 1 for Bruno.
    expect(compared.bothLoved).toEqual([
      {
        filmId: 'tt9000201',
        title: 'Ponte Aérea',
        year: 2016,
        mine: 9,
        theirs: 10,
      },
    ])
  })

  test('below the minimum of shared films, no agreement nor disagreements', async () => {
    const fixture = useFixture()

    const compared = await fixture.ok(compareStats({ a: 'bruno', b: 'quim' }))

    expect(compared.minShared).toBe(10)
    expect(compared.shared).toBe(4)
    expect(compared.agreement).toBeNull()
    expect(compared.disagreements).toEqual([])
  })

  test('the films both saw count each Já visto of the two, rated or not', async () => {
    const fixture = useFixture()
    await fixture.ok(personCreate({ name: 'Olga' }))
    await fixture.ok(personCreate({ name: 'Pia' }))
    for (const film of ['tt9000201', 'tt9001902'])
      await fixture.ok(personSeen({ person: 'olga', film, author: AUTHOR }))
    for (const film of ['tt9000201', 'tt9003501'])
      await fixture.ok(personSeen({ person: 'pia', film, author: AUTHOR }))

    const compared = await fixture.ok(compareStats({ a: 'olga', b: 'pia' }))

    expect(compared.bothSeen).toBe(1)
    expect(compared.shared).toBe(0)
    expect(compared.bothLoved).toEqual([])
  })

  test("each one's side is her all-time stats", async () => {
    const fixture = useFixture()

    const compared = await fixture.ok(compareStats({ a: 'bruno', b: 'quim' }))

    const [bruno, quim] = compared.people
    expect([bruno.person, bruno.name, quim.person, quim.name]).toEqual([
      'bruno',
      'Bruno',
      'quim',
      'Quim',
    ])
    for (const side of compared.people) {
      const stats = await fixture.ok(
        personStats({ person: side.person, period: 'all' }),
      )
      expect(side.films).toBe(stats.totals.films)
      expect(side.ratings).toEqual(stats.ratings)
      expect(side.decades).toEqual(stats.decades)
      expect(side.genres).toEqual(stats.genres)
      expect(side.directors).toEqual(stats.crew.directors)
    }
  })

  test('a name of no one fails, on either side', async () => {
    const fixture = useFixture()

    for (const request of [
      { a: 'ninguém', b: 'quim' },
      { a: 'bruno', b: 'ninguém' },
    ]) {
      const outcome = await fixture.run(compareStats(request))
      expect(outcome.output).toMatchObject({
        error: { code: 'unknown_person' },
      })
    }
  })

  test('a Pessoa with herself is invalid usage', async () => {
    const fixture = useFixture()

    const outcome = await fixture.run(compareStats({ a: 'bruno', b: 'Bruno' }))

    expect(outcome.output).toMatchObject({ error: { code: 'invalid_usage' } })
  })
})
