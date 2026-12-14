// The Estatísticas [stats] of a Pessoa (#610, map #586): sections over the
// films of a period. All time, the set is her distinct Já vistos. The
// expected values are counted by hand in tests/fixture/LEIAME.md
// ("Estatísticas").
import { expect, test } from 'vite-plus/test'
import {
  importLetterboxd,
  personCreate,
  personRate,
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

/** Olga's diary over two years. 2023-12-25 and 2024-01-01 are Mondays, so
 * her weeks with an Assistida run 2023-W52 to 2024-W03 without a gap. The
 * 2024-01-09 O Farol de Areia is a Reprise (she saw it in 2023); the second
 * Maré Baixa of 2024 is one too. Linha Cruzada is from 2024. */
const olgaDiary = () =>
  zipOf([
    [
      'diary.csv',
      'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n' +
        '2023-12-26,O Farol de Areia,2012,https://boxd.it/y1,,,,2023-12-25\n' +
        '2024-01-02,Maré Baixa,2015,https://boxd.it/y2,,,,2024-01-01\n' +
        '2024-01-02,Cidade de Vidro,2018,https://boxd.it/y3,,,,2024-01-01\n' +
        '2024-01-10,O Farol de Areia,2012,https://boxd.it/y4,,,,2024-01-09\n' +
        '2024-01-18,Linha Cruzada,2024,https://boxd.it/y5,,,,2024-01-17\n' +
        '2024-03-06,Maré Baixa,2015,https://boxd.it/y6,,,,2024-03-05\n',
    ],
  ])

const withOlgaDiary = async (fixture: ReturnType<typeof useFixture>) => {
  await fixture.ok(personCreate({ name: 'Olga' }))
  await fixture.ok(
    importLetterboxd({
      person: 'olga',
      original: 'letterboxd-olga.zip',
      content: olgaDiary(),
      author: AUTHOR,
    }),
    TMDB_ON,
  )
  return fixture
}

// personStats:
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

test('a year: her Assistidas of that year, each Reprise adding its runtime', async () => {
  const fixture = await withOlgaDiary(useFixture())

  const stats = await fixture.ok(
    personStats({ person: 'olga', period: { year: 2024 } }),
  )

  expect(stats.period).toEqual({ year: 2024 })
  // Maré Baixa, Cidade de Vidro, O Farol de Areia and Linha Cruzada.
  expect(stats.totals.films).toBe(4)
  // 98 + 121 + 112 + 94, and 98 again for the second Maré Baixa.
  expect(stats.totals.minutes).toBe(523)
  expect(stats.decades.map(({ decade, films }) => [decade, films])).toEqual([
    [2010, 3],
    [2020, 1],
  ])
})

test('calendar: her viewings of a year per month, week and weekday', async () => {
  const fixture = await withOlgaDiary(useFixture())

  const { calendar } = await fixture.ok(
    personStats({ person: 'olga', period: { year: 2024 } }),
  )

  expect(calendar.months).toEqual(
    [4, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0].map((viewings, i) => ({
      month: `2024-${String(i + 1).padStart(2, '0')}`,
      viewings,
    })),
  )
  expect(calendar.weeks).toEqual([
    { week: '2024-W01', viewings: 2 },
    { week: '2024-W02', viewings: 1 },
    { week: '2024-W03', viewings: 1 },
    { week: '2024-W10', viewings: 1 },
  ])
  // Monday to Sunday: two on 01-01, Tuesdays 01-09 and 03-05, Wednesday 01-17.
  expect(calendar.weekdays).toEqual([2, 2, 1, 0, 0, 0, 0])
  // Each day with an Assistida, for the year's calendar heat (#621).
  expect(calendar.days).toEqual([
    { date: '2024-01-01', viewings: 2 },
    { date: '2024-01-09', viewings: 1 },
    { date: '2024-01-17', viewings: 1 },
    { date: '2024-03-05', viewings: 1 },
  ])
  expect(calendar.busyDays).toBe(1)
  expect(calendar.repeats).toEqual({ first: 3, repeats: 2 })
  expect(calendar.released).toEqual({ inYear: 1, earlier: 3 })
  expect(calendar.years).toEqual([2023, 2024])
})

test('calendar: the films behind each year, month and weekday (#1724)', async () => {
  const fixture = await withOlgaDiary(useFixture())

  const year = await fixture.ok(
    personStats({ person: 'olga', period: { year: 2024 } }),
  )
  const all = await fixture.ok(personStats({ person: 'olga', period: 'all' }))

  const names = (films: ReadonlyArray<{ title: string | null }> = []) =>
    films.map((film) => film.title)
  // January, the most recently watched first: Linha Cruzada on 01-17, O
  // Farol on 01-09, and the two of 01-01 by title.
  expect(names(year.calendar.titles.months['2024-01'])).toEqual([
    'Linha Cruzada',
    'O Farol de Areia',
    'Cidade de Vidro',
    'Maré Baixa',
  ])
  expect(names(year.calendar.titles.months['2024-03'])).toEqual(['Maré Baixa'])
  expect(year.calendar.titles.months['2024-02']).toBeUndefined()
  // Tuesdays: Maré Baixa on 03-05, then O Farol on 01-09.
  expect(names(year.calendar.titles.weekdays[1])).toEqual([
    'Maré Baixa',
    'O Farol de Areia',
  ])
  expect(year.calendar.titles.weekdays[3]).toEqual([])
  // All time, each film once per year, at its latest day there: Maré
  // Baixa's 03-05 puts it first.
  expect(names(all.calendar.titles.years['2023'])).toEqual(['O Farol de Areia'])
  expect(names(all.calendar.titles.years['2024'])).toEqual([
    'Maré Baixa',
    'Linha Cruzada',
    'O Farol de Areia',
    'Cidade de Vidro',
  ])
  expect(all.calendar.titles.years['2024']?.[0]).toMatchObject({
    filmId: expect.stringMatching(/^tt/),
    year: 2015,
  })
})

test('calendar: the longest streak of ISO weeks, inside the year or across years', async () => {
  const fixture = await withOlgaDiary(useFixture())

  const year = await fixture.ok(
    personStats({ person: 'olga', period: { year: 2024 } }),
  )
  const all = await fixture.ok(personStats({ person: 'olga', period: 'all' }))

  expect(year.calendar.streak).toEqual({
    weeks: 3,
    start: '2024-01-01',
    end: '2024-01-17',
  })
  expect(all.calendar.streak).toEqual({
    weeks: 4,
    start: '2023-12-25',
    end: '2024-01-17',
  })
  expect(all.calendar.repeats).toEqual({ first: 4, repeats: 2 })
  expect(all.calendar.released).toBeNull()
})

test('a year without Assistidas has empty sections and still lists her years', async () => {
  const fixture = await withOlgaDiary(useFixture())

  const stats = await fixture.ok(
    personStats({ person: 'olga', period: { year: 2022 } }),
  )

  expect(stats.totals).toEqual({
    films: 0,
    minutes: 0,
    withoutDuration: 0,
    directors: 0,
    countries: 0,
  })
  expect(stats.ratings).toEqual({
    count: 0,
    mean: null,
    buckets: [],
    showRatings: 0,
  })
  expect(stats.decades).toEqual([])
  expect(stats.calendar).toEqual({
    months: [],
    weeks: [],
    weekdays: [],
    days: [],
    busyDays: 0,
    streak: null,
    repeats: { first: 0, repeats: 0 },
    released: { inYear: 0, earlier: 0 },
    years: [2023, 2024],
    titles: { years: {}, months: {}, weekdays: [] },
  })
})

test('a Pessoa without Já vistos has empty sections', async () => {
  const fixture = useFixture()

  const stats = await fixture.ok(personStats({ person: 'teo', period: 'all' }))

  expect(stats.totals).toEqual({
    films: 0,
    minutes: 0,
    withoutDuration: 0,
    directors: 0,
    countries: 0,
  })
  expect(stats.ratings).toEqual({
    count: 0,
    mean: null,
    buckets: [],
    showRatings: 0,
  })
  expect(stats.decades).toEqual([])
})

test('a Série de TV is left out: her Nota of a show is no film', async () => {
  const fixture = useFixture()
  await fixture.ok(
    personRate({
      person: 'teo',
      ratings: [{ film: 'tt9050701', rating: 9 }],
      author: AUTHOR,
    }),
  )

  const stats = await fixture.ok(personStats({ person: 'teo', period: 'all' }))

  expect(stats.totals.films).toBe(0)
  expect(stats.ratings.count).toBe(0)
  // Counted apart, so the page says why Avaliar counts one more (#1106).
  expect(stats.ratings.showRatings).toBe(1)
  expect(stats.decades).toEqual([])
  // A Nota of a show and no episode: no Séries tab (#1106).
  expect(stats.tabs.shows).toBe(false)
})

test('a name of no one is unknown_person, as on her page', async () => {
  const fixture = useFixture()

  const outcome = await fixture.run(
    personStats({ person: 'ninguém', period: 'all' }),
  )

  expect(outcome.exitCode).toBe(1)
  expect(outcome.output).toMatchObject({ error: { code: 'unknown_person' } })
})
