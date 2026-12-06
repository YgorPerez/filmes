// The Estatísticas [stats] of a Pessoa (#610, map #586): sections over the
// films of a period. All time, the set is her distinct Já vistos. The
// expected values are counted by hand in tests/fixture/LEIAME.md
// ("Estatísticas").
import { describe, expect, test } from 'vite-plus/test'
import {
  importLetterboxd,
  personCreate,
  personSeen,
  personStats,
  type Vars,
} from '../../src/index.ts'
import { useFixture } from '../fixture.ts'
import { zipOf } from '../imports/zip.ts'
import { RECORDINGS } from '../sources/support.ts'

const AUTHOR = { name: 'Dono', email: 'dono@example.org' }
const TMDB_ON: Vars = {
  FILMES_TMDB_CHAVE: 'chave-de-teste',
  FILMES_GRAVACOES: RECORDINGS,
}

/** Olga's diary: O Farol de Areia twice, Maré Baixa with Rewatch=Yes, and
 * Cidade de Vidro only in watched.csv. */
const olgaExport = () =>
  zipOf([
    [
      'watched.csv',
      'Date,Name,Year,Letterboxd URI\n' +
        '2024-03-12,Cidade de Vidro,2018,https://boxd.it/w2\n',
    ],
    [
      'diary.csv',
      'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n' +
        '2024-01-11,O Farol de Areia,2012,https://boxd.it/d1,4.5,,,2024-01-10\n' +
        '2024-03-06,O Farol de Areia,2012,https://boxd.it/d2,,,,2024-03-05\n' +
        '2024-02-12,Maré Baixa,2015,https://boxd.it/d3,2,Yes,,2024-02-11\n',
    ],
  ])

describe('personStats', () => {
  test("totals: Bruno's films, hours, directors and countries", async () => {
    const fixture = useFixture()

    const stats = await fixture.ok(
      personStats({ person: 'bruno', period: 'all' }),
    )

    expect(stats.person).toBe('bruno')
    expect(stats.period).toBe('all')
    expect(stats.totals).toEqual({
      films: 11,
      minutes: 1186,
      withoutDuration: 0,
      directors: 5,
      countries: 2,
    })
  })

  test("ratings: Bruno's Notas on 1 to 10, with mean and count", async () => {
    const fixture = useFixture()

    const { ratings } = await fixture.ok(
      personStats({ person: 'bruno', period: 'all' }),
    )

    expect(ratings.count).toBe(11)
    // (10 + 9 + 8 + 9 + 8 + 8 + 7 + 10 + 8 + 2 + 4) / 11.
    expect(ratings.mean).toBeCloseTo(83 / 11)
    expect(ratings.buckets).toEqual(
      [0, 1, 0, 1, 0, 0, 1, 4, 2, 2].map((count, i) => ({
        rating: i + 1,
        count,
      })),
    )
  })

  test("decades: Bruno's films per decade, with the mean Nota", async () => {
    const fixture = useFixture()

    const { decades } = await fixture.ok(
      personStats({ person: 'bruno', period: 'all' }),
    )

    expect(decades.map(({ decade, films }) => [decade, films])).toEqual([
      [2000, 1],
      [2010, 9],
      [2020, 1],
    ])
    expect(decades.map((d) => d.mean)).toEqual([
      10,
      // 8 + 10 + 2 + 7 + 9 + 9 + 8 + 8 + 8, from 2011 to 2019.
      expect.closeTo(69 / 9),
      4,
    ])
  })

  test('totals: a Reprise adds its runtime again; a film without one counts apart', async () => {
    const fixture = useFixture()
    await fixture.ok(personCreate({ name: 'Olga' }))
    await fixture.ok(
      importLetterboxd({
        person: 'olga',
        original: 'letterboxd-olga.zip',
        content: olgaExport(),
        author: AUTHOR,
      }),
      TMDB_ON,
    )
    // Rolo Perdido (tt9061001) has no runtime.
    await fixture.ok(
      personSeen({ person: 'olga', film: 'tt9061001', author: AUTHOR }),
    )

    const { totals } = await fixture.ok(
      personStats({ person: 'olga', period: 'all' }),
    )

    expect(totals.films).toBe(4)
    // 112 + 98 + 121 once each, and 112 + 98 again for the two Reprises.
    expect(totals.minutes).toBe(541)
    expect(totals.withoutDuration).toBe(1)
  })

  test('a Pessoa without Já vistos has empty sections', async () => {
    const fixture = useFixture()

    const stats = await fixture.ok(
      personStats({ person: 'teo', period: 'all' }),
    )

    expect(stats.totals).toEqual({
      films: 0,
      minutes: 0,
      withoutDuration: 0,
      directors: 0,
      countries: 0,
    })
    expect(stats.ratings).toEqual({ count: 0, mean: null, buckets: [] })
    expect(stats.decades).toEqual([])
  })

  test('a name of no one is unknown_person, as on her page', async () => {
    const fixture = useFixture()

    const outcome = await fixture.run(
      personStats({ person: 'ninguém', period: 'all' }),
    )

    expect(outcome.exitCode).toBe(1)
    expect(outcome.output).toMatchObject({ error: { code: 'unknown_person' } })
  })
})
