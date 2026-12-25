import { describe, expect, test } from 'vite-plus/test'
import {
  markEpisodes,
  personCreate,
  personRate,
  personStats,
  publicStatsTitles,
  publicStatsValues,
  signIn,
  statsTitles,
  statsValues,
  type RunOptions,
  type StatsKind,
  type StatsPeriod,
  type StatsValues,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { watch } from '../social/watch.ts'

// What the Estatísticas count, and the titles behind each number (#3193, spec #3166, D26). The expected values are
// counted by hand: O Farol de Areia (112 min) twice in 2024, Maré Baixa (98) once, Cidade de Vidro (121) without a day,
// Lanterna do Vale (95, an anime of 2018) in 2025, and two episodes of Vila Serena (44 and 46) in June 2025.

const FAROL = 'tt9000101'
const MARE = 'tt9000102'
const VIDRO = 'tt9000103'
const LANTERNA = 'tt9271301'
const VILA = 'tt9050701'
const NORTE = 'tt9050703'

const withOlga = async (fixture: Fixture) => {
  const { ok } = fixture
  await ok(personCreate({ name: 'Olga' }))
  await ok(watch('olga', { film: FAROL, watched: '2024-01-10', rating: 9 }))
  await ok(watch('olga', { film: MARE, watched: '2024-02-11', rating: 4 }))
  await ok(watch('olga', { film: FAROL, watched: '2024-03-05', rewatch: true }))
  await ok(watch('olga', { film: VIDRO, watched: null }))
  await ok(watch('olga', { film: LANTERNA, watched: '2025-06-02', rating: 10 }))
  const mark = (episode: string, date: string) =>
    ok(markEpisodes({ person: 'olga', show: VILA, episodes: [episode], date }))
  await mark('tt9050711', '2025-06-02')
  await mark('tt9050712', '2025-06-09')
  await ok(personRate({ person: 'olga', ratings: [{ film: VILA, rating: 9 }] }))
  return fixture
}

const olga = (kind: StatsKind = 'all', period: StatsPeriod = 'all') => ({
  person: 'olga',
  kind,
  period,
})

/** Each value the page can choose, with how many titles it says it has. */
const chosen = (values: StatsValues): [string, number][] => [
  ['total', values.titles],
  ...values.numbers.map((n): [string, number] => [n.key, n.titles]),
  ...[
    ...values.months,
    ...values.years,
    ...values.weekdays,
    ...values.days,
    ...values.ratings.bars,
    ...values.decades,
    ...values.crowd.bars,
  ].map((bar): [string, number] => [bar.key, bar.titles]),
]

const number = (values: StatsValues, key: string) =>
  values.numbers.find((n) => n.key === key)?.value

describe('the values', () => {
  test('films and Séries count together, or each alone', async () => {
    const { ok } = await withOlga(useFixture())

    const all = await ok(statsValues(olga()))
    const films = await ok(statsValues(olga('films')))
    const shows = await ok(statsValues(olga('shows')))

    expect(all.minutes).toBe(112 * 2 + 98 + 121 + 95 + 44 + 46)
    expect(films.minutes).toBe(112 * 2 + 98 + 121 + 95)
    expect(shows.minutes).toBe(44 + 46)
    expect([number(all, 'films'), number(all, 'shows')]).toEqual([4, 1])
    expect(number(all, 'episodes')).toBe(2)
    expect(number(all, 'repeats')).toBe(1)
    expect(all.undated).toBe(1)
    expect(all.ratings).toMatchObject({ count: 4, mean: 8 })
    expect(films.ratings.count).toBe(3)
  })

  test('an anime counts in Anime and still in Filmes', async () => {
    const { ok } = await withOlga(useFixture())

    const anime = await ok(statsValues(olga('anime')))
    const titles = await ok(statsTitles({ ...olga('anime'), of: 'total' }))
    const films = await ok(statsTitles({ ...olga('films'), of: 'total' }))

    expect(anime.minutes).toBe(95)
    expect(titles.titles).toMatchObject([
      { id: LANTERNA, kind: 'film', anime: true, rating: 10 },
    ])
    expect(films.titles.map((t) => t.id)).toContain(LANTERNA)
    const stats = await ok(personStats(olga('anime')))
    expect(stats.totals.films).toBe(1)
    expect(stats.tabs.years).toEqual([2024, 2025])
  })

  test('the months of every year join in twelve bars', async () => {
    const { ok } = await withOlga(useFixture())

    const { months, years, weekdays, days } = await ok(statsValues(olga()))

    expect(months).toHaveLength(12)
    expect(months[5]).toEqual({
      key: 'month:06',
      titles: 2,
      viewings: 1,
      episodes: 2,
    })
    expect(years.map((y) => [y.key, y.titles])).toEqual([
      ['year:2024', 2],
      ['year:2025', 2],
    ])
    // 2024-01-10 is a Wednesday, 2025-06-02 and 2025-06-09 are Mondays.
    expect(weekdays[0]).toMatchObject({ key: 'weekday:1', titles: 2 })
    expect(weekdays[2]?.titles).toBe(1)
    expect(days).toEqual([])
  })

  test('a year has its days, and only what she saw in it', async () => {
    const { ok } = await withOlga(useFixture())

    const year = await ok(statsValues(olga('all', { year: 2025 })))

    expect(year.days.map((d) => [d.key, d.titles])).toEqual([
      ['day:2025-06-02', 2],
      ['day:2025-06-09', 1],
    ])
    expect(year.years).toEqual([])
    expect(number(year, 'films')).toBe(1)
    expect(number(year, 'earlier')).toBe(2)
    expect(year.streak).toEqual({
      weeks: 2,
      start: '2025-06-02',
      end: '2025-06-09',
    })
    expect(year.numbers).toContainEqual({ key: 'streak', value: 2, titles: 2 })
  })

  test('each month from her first to her last has its films and Séries apart', async () => {
    const { ok } = await withOlga(useFixture())

    const { trend, undated } = await ok(statsValues(olga()))

    // 2024-01 to 2025-06, and Cidade de Vidro, without a day, in none.
    expect(trend).toHaveLength(18)
    expect(trend.slice(0, 5)).toEqual([
      { month: '2024-01', films: 1, shows: 0, episodes: 0 },
      { month: '2024-02', films: 1, shows: 0, episodes: 0 },
      { month: '2024-03', films: 1, shows: 0, episodes: 0 },
      { month: '2024-04', films: 0, shows: 0, episodes: 0 },
      { month: '2024-05', films: 0, shows: 0, episodes: 0 },
    ])
    expect(trend.at(-1)).toEqual({
      month: '2025-06',
      films: 1,
      shows: 1,
      episodes: 2,
    })
    expect(undated).toBe(1)
  })

  test('the episodes without a day of a Série that has some are counted, for no month has them', async () => {
    const { ok } = await withOlga(useFixture())
    const mark = (show: string, episodes: string[]) =>
      ok(markEpisodes({ person: 'olga', show, episodes }))
    await mark(VILA, ['tt9050713'])
    for (const kind of ['all', 'shows'] as const) {
      const { undatedEpisodes, undated } = await ok(statsValues(olga(kind)))
      expect([undatedEpisodes, undated]).toEqual([1, kind === 'all' ? 1 : 0])
    }

    // Of a Série with no day at all, the title already says it.
    await mark(NORTE, ['tt9050731'])
    const all = await ok(statsValues(olga()))
    expect([all.undatedEpisodes, all.undated]).toEqual([1, 2])
    const films = await ok(statsValues(olga('films')))
    expect(films.undatedEpisodes).toBe(0)
    const year = await ok(statsValues(olga('all', { year: 2025 })))
    expect([year.undatedEpisodes, year.undated]).toEqual([0, 0])
  })

  test('a year has its twelve months, and the bars of each say the same', async () => {
    const { ok } = await withOlga(useFixture())

    for (const kind of ['all', 'films', 'shows', 'anime'] as const) {
      const year = { year: 2025 }
      const { trend, months } = await ok(statsValues(olga(kind, year)))
      expect(trend.map(({ month }) => month.slice(0, 5))).toEqual(
        Array.from({ length: 12 }, () => '2025-'),
      )
      expect(
        trend.map((m) => [
          `month:${m.month.slice(5)}`,
          m.films + m.shows,
          m.episodes,
        ]),
      ).toEqual(months.map((bar) => [bar.key, bar.titles, bar.episodes]))
    }
  })

  test('the year she is in stops at this month', async () => {
    const { ok } = await withOlga(useFixture())
    await ok(watch('olga', { film: MARE, watched: '2026-03-04' }))

    const { trend } = await ok(statsValues(olga('all', { year: 2026 })))

    // Today is 2026-11-20 in the tests.
    expect(trend.map(({ month }) => month)).toEqual(
      ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11'].map(
        (month) => `2026-${month}`,
      ),
    )
    expect(trend[2]).toMatchObject({ films: 1, shows: 0 })
    expect(trend[10]).toMatchObject({ films: 0, shows: 0 })
  })

  test('nobody with nothing seen has a bar', async () => {
    const { ok } = useFixture()

    const values = await ok(statsValues({ person: 'teo', period: 'all' }))

    expect(values).toMatchObject({
      minutes: 0,
      titles: 0,
      months: [],
      trend: [],
      weekdays: [],
      numbers: [],
      ratings: { count: 0, mean: null, bars: [] },
    })
  })
})

describe('the titles behind a value', () => {
  test('every list adds up to its value, in each kind and period', async () => {
    const { ok } = await withOlga(useFixture())

    for (const kind of ['all', 'films', 'shows', 'anime'] as const)
      for (const period of ['all', { year: 2024 }, { year: 2025 }] as const) {
        const values = await ok(statsValues(olga(kind, period)))
        const lists = []
        for (const [of] of chosen(values)) {
          const list = await ok(statsTitles({ ...olga(kind, period), of }))
          expect(new Set(list.titles.map((t) => t.id)).size).toBe(list.total)
          lists.push([of, list.titles.length])
        }
        expect(lists).toEqual(chosen(values))
      }
  })

  test('the latest first, each once, with her Nota and the day', async () => {
    const { ok } = await withOlga(useFixture())

    const list = await ok(statsTitles({ ...olga(), of: 'year:2024' }))

    expect(list.titles).toEqual([
      {
        id: FAROL,
        kind: 'film',
        title: 'O Farol de Areia',
        year: 2012,
        rating: 9,
        day: '2024-03-05',
        imdb: null,
        times: 2,
      },
      expect.objectContaining({ id: MARE, rating: 4, day: '2024-02-11' }),
    ])
  })

  test('a page at a time, to the end', async () => {
    const { ok } = await withOlga(useFixture())
    const page = (offset: number) =>
      ok(statsTitles({ ...olga(), of: 'total', offset, limit: 2 }))

    const pages = [await page(0), await page(2), await page(4)]

    expect(pages.map((p) => p.total)).toEqual([5, 5, 5])
    // Her highest Notas first: the page opens over them.
    expect(pages.flatMap((p) => p.titles.map((t) => t.id))).toEqual([
      LANTERNA,
      VILA,
      FAROL,
      MARE,
      VIDRO,
    ])
  })

  test('a value of no one is invalid usage', async () => {
    const { run } = await withOlga(useFixture())

    const outcome = await run(statsTitles({ ...olga(), of: 'month:13' }))

    expect(outcome.output).toMatchObject({ error: { code: 'invalid_usage' } })
  })
})

test('her Perfil shows the same without what is private', async () => {
  const { ok, run } = useFixture()
  const signed = await ok(
    signIn({ sub: 'ana', email: 'ana@example.org', name: 'Ana' }),
  )
  if (signed.kind !== 'account') throw new Error('no account')
  const as: RunOptions = { account: signed.account, owner: 'ana' }
  await ok(
    watch('ana', { film: FAROL, watched: '2025-01-10', rating: 8 }),
    {},
    as,
  )
  await ok(
    watch('ana', {
      film: MARE,
      watched: '2025-01-11',
      rating: 2,
      private: true,
    }),
    {},
    as,
  )
  const asked = { handle: 'ana', viewer: null, period: 'all' } as const

  const mine = await ok(statsValues({ person: 'ana', period: 'all' }), {}, as)
  const open = await ok(publicStatsValues(asked))
  const total = await ok(publicStatsTitles({ ...asked, of: 'total' }))

  expect(mine.titles).toBe(2)
  expect(open).toMatchObject({ titles: 1, minutes: 112, ratings: { count: 1 } })
  expect(total.titles.map((t) => t.id)).toEqual([FAROL])
  for (const of of ['month:01', 'rating:2', 'weekday:6']) {
    const list = await run(publicStatsTitles({ ...asked, of }))
    expect(JSON.stringify(list.output)).not.toContain(MARE)
  }
  const nobody = await run(publicStatsValues({ ...asked, handle: 'bruno' }))
  expect(nobody.output).toMatchObject({ error: { code: 'not_found' } })
})
