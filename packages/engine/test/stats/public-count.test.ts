import { describe, expect, test } from 'vite-plus/test'
import {
  importLetterboxd,
  markEpisodes,
  personStats,
  publicStats,
  publicStatsTitles,
  publicStatsValues,
  publicYearInReview,
  setShowHistory,
  statsValues,
  type StatsValues,
} from '../../src/index.ts'
import { signUp } from '../data/accounts.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { zipOf } from '../imports/zip.ts'
import { RECORDINGS } from '../sources/support.ts'
import { watch, type TestWatch } from '../social/watch.ts'

// What the Estatísticas and the Retrospectiva of a Perfil count and say of a day: only what the Perfil itself shows.

const FAROL = 'tt9000101'
const MARE = 'tt9000102'
const VIDRO = 'tt9000103'
const VILA = 'tt9050701'
const LANTERNA = 'tt9271301'

const AUTHOR = { name: 'Ana', email: 'ana@example.org' }

const withAna = async (fixture: Fixture, ...watches: TestWatch[]) => {
  const { as } = await signUp(fixture, 'ana', 'Ana')
  for (const one of watches) await fixture.ok(watch('ana', one), {}, as)
  return { fixture, as }
}

const number = (values: StatsValues, key: string) =>
  values.numbers.find((n) => n.key === key)?.value ?? 0

const open = { handle: 'ana', viewer: null } as const

test('a Perfil numbers the times over the ones it shows, and she over all of hers', async () => {
  const { fixture, as } = await withAna(useFixture(), {
    film: FAROL,
    watched: '2024-05-02',
    private: true,
  })
  await fixture.ok(
    importLetterboxd({
      person: 'ana',
      original: 'letterboxd-ana.zip',
      content: zipOf([
        [
          'diary.csv',
          'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n' +
            '2025-03-10,O Farol de Areia,2012,https://boxd.it/d1,,,,2025-03-10\n' +
            '2025-01-10,Maré Baixa,2015,https://boxd.it/d2,,,,2025-01-10\n' +
            '2025-02-10,Maré Baixa,2015,https://boxd.it/d3,,,,2025-02-10\n' +
            '2025-04-10,Cidade de Vidro,2018,https://boxd.it/d4,,Yes,,2025-04-10\n',
        ],
      ]),
      author: AUTHOR,
    }),
    { FILMES_TMDB_CHAVE: 'chave-de-teste', FILMES_GRAVACOES: RECORDINGS },
    as,
  )
  const { ok } = fixture
  const period = { year: 2025 }

  const hers = await ok(statsValues({ person: 'ana', period }), {}, as)
  const shown = await ok(publicStatsValues({ ...open, period }))
  const repeats = await ok(
    publicStatsTitles({ ...open, period, of: 'repeats' }),
  )
  const review = await ok(publicYearInReview({ ...open, year: 2025 }))

  expect([number(hers, 'first'), number(hers, 'repeats')]).toEqual([1, 3])
  expect([number(shown, 'first'), number(shown, 'repeats')]).toEqual([2, 2])
  // The one she marked herself stays a Reprise.
  expect(repeats.titles.map(({ id }) => id)).toEqual([VIDRO, MARE])
  expect(review.repeats).toEqual({ first: 2, repeats: 2 })
})

test('the line of a Perfil ends where what it shows does', async () => {
  const { fixture, as } = await withAna(
    useFixture(),
    { film: FAROL, watched: '2025-01-10' },
    { film: MARE, watched: '2025-03-10' },
    { film: LANTERNA, watched: '2025-02-10', private: true },
    { film: VIDRO, watched: '2025-05-10', private: true },
  )
  const { ok } = fixture
  const period = 'all'

  const hers = await ok(statsValues({ person: 'ana', period }), {}, as)
  const shown = await ok(publicStatsValues({ ...open, period }))

  const films = ({ trend }: StatsValues) =>
    trend.map((one) => [one.month, one.films])
  expect(films(hers)).toEqual([
    ['2025-01', 1],
    ['2025-02', 1],
    ['2025-03', 1],
    ['2025-04', 0],
    ['2025-05', 1],
  ])
  expect(films(shown)).toEqual([
    ['2025-01', 1],
    ['2025-02', 0],
    ['2025-03', 1],
  ])
})

describe('with the Diário off the Perfil', () => {
  const hiding = async (fixture: Fixture) => {
    const { as } = await withAna(
      fixture,
      { film: FAROL, watched: '2025-03-10', rating: 8 },
      { film: MARE, watched: '2025-03-10', rating: 6 },
      { film: VIDRO, watched: '2025-03-21', rating: 9 },
      { film: FAROL, watched: '2025-04-02', rewatch: true },
    )
    await fixture.ok(
      markEpisodes({
        person: 'ana',
        show: VILA,
        episodes: ['tt9050711'],
        date: '2025-05-05',
      }),
      {},
      as,
    )
    await fixture.ok(
      setShowHistory({ person: 'ana', show: false, author: AUTHOR }),
      {},
      as,
    )
    return { fixture, as }
  }
  const period = { year: 2025 }
  const DAY = /\d{4}-\d{2}-\d{2}/

  const publicReads = async ({ ok }: Fixture, viewer: string | null) => {
    const asked = { handle: 'ana', viewer, period }
    return {
      values: await ok(publicStatsValues(asked)),
      total: await ok(publicStatsTitles({ ...asked, of: 'total' })),
      month: await ok(publicStatsTitles({ ...asked, of: 'month:03' })),
      director: await ok(
        publicStatsTitles({ ...asked, of: 'directors/Q9000001' }),
      ),
      sections: await ok(publicStats(asked)),
      review: await ok(publicYearInReview({ ...asked, year: 2025 })),
    }
  }

  test.each([null, 'ana', 'bruno'])(
    'the months stay and no day comes, to %s',
    async (viewer) => {
      const { fixture } = await hiding(useFixture())

      const { values, total, month, director, sections, review } =
        await publicReads(fixture, viewer)

      expect(values.titles).toBe(4)
      expect(values.undated).toBe(0)
      expect(values.months[2]).toMatchObject({ key: 'month:03', titles: 3 })
      expect(values.trend[2]).toMatchObject({ month: '2025-03', films: 3 })
      expect(values.trend[4]).toMatchObject({ shows: 1, episodes: 1 })
      expect(month.titles.map(({ id }) => id)).toEqual([VIDRO, FAROL, MARE])
      expect(director.total).toBe(3)
      expect(number(values, 'repeats')).toBe(1)
      expect(sections.calendar.months[2]).toMatchObject({ viewings: 3 })
      expect(review.highlights.top.map(({ filmId }) => filmId)).toEqual([
        VIDRO,
        FAROL,
        MARE,
      ])
      expect(values).toMatchObject({ days: [], weekdays: [], streak: null })
      expect(
        JSON.stringify([values, total, month, director, sections, review]),
      ).not.toMatch(DAY)
    },
  )

  test('no day, weekday or run of weeks can be asked for', async () => {
    const { fixture } = await hiding(useFixture())

    for (const of of ['day:2025-03-10', 'weekday:1', 'streak', 'busy']) {
      const list = await fixture.ok(publicStatsTitles({ ...open, period, of }))
      expect(list).toEqual({ of, total: 0, titles: [] })
    }
  })

  test('her own page keeps them, and the Perfil gets them back with the Diário', async () => {
    const { fixture, as } = await hiding(useFixture())
    const { ok } = fixture

    const hers = await ok(statsValues({ person: 'ana', period }), {}, as)
    const sections = await ok(personStats({ person: 'ana', period }), {}, as)
    await ok(
      setShowHistory({ person: 'ana', show: true, author: AUTHOR }),
      {},
      as,
    )
    const { values, total, review } = await publicReads(fixture, null)

    for (const { days, streak } of [hers, values]) {
      expect(days).toHaveLength(4)
      expect(streak?.start).toBe('2025-03-10')
    }
    expect(sections.calendar.days).toHaveLength(3)
    expect(total.titles.map(({ day }) => day)).toContain('2025-03-21')
    expect(review.highlights.first?.date).toBe('2025-03-10')
  })
})
