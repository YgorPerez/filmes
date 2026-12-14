import { expect, test, onTestFinished } from 'vite-plus/test'
import {
  browseCatalog,
  type Engine,
  importLetterboxd,
  makeEngine,
  markEpisodes,
  type Outcome,
  personCreate,
  personRate,
  personSeen,
  personStats,
  type PersonStatsRequest,
  publicStats,
  reloadData,
  type RunOptions,
  signIn,
  type Vars,
  yearInReview,
  yearsInReview,
} from '../../src/index.ts'
import { legacyEntry, type LegacyEntry } from '../social/watch.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { zipOf } from '../imports/zip.ts'
import { RECORDINGS } from '../sources/support.ts'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { weightsWith } from '../recommendation/support.ts'

const AUTHOR = { name: 'Dono', email: 'dono@example.org' }

const TMDB_ON: Vars = {
  FILMES_TMDB_CHAVE: 'chave-de-teste',
  FILMES_GRAVACOES: RECORDINGS,
}

// Person stats

// The Estatísticas [stats] of a Pessoa (#610, map #586): sections over the
// films of a period. All time, the set is her distinct Já vistos. The
// expected values are counted by hand in tests/fixture/LEIAME.md
// ("Estatísticas").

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

// Stats reads

// How the Estatísticas are read (#1085, map #1070): through the cache of
// results while the data is the same, each section a timed part of the
// call, and only the sections of the kind the page counts.

/** An engine over the fixture for the whole test, as the app keeps one. */
const engineOf = (fixture: Fixture): Engine => {
  const engine = makeEngine(fixture.vars)
  onTestFinished(() => engine.dispose())
  return engine
}

const valueOf = <A>(outcome: Outcome<A>): A => {
  if (outcome.exitCode !== 0)
    throw new Error(`expected success, got ${JSON.stringify(outcome)}`)
  return outcome.output
}

/** Her stats, and the parts the call timed. */
const timed = async (engine: Engine, request: PersonStatsRequest) => {
  const parts: string[] = []
  const stats = valueOf(
    await engine.run(personStats(request), {
      onTiming: (name) => parts.push(name),
    }),
  )
  return { stats, parts }
}

/** Olga, with a film she rated and two episodes of Vila Serena. */
const withOlga = async (fixture: Fixture) => {
  await fixture.ok(personCreate({ name: 'Olga' }))
  await fixture.ok(
    personRate({
      person: 'olga',
      ratings: [{ film: 'tt9000101', rating: 8 }],
      author: AUTHOR,
    }),
  )
  await fixture.ok(
    markEpisodes({
      person: 'olga',
      show: 'tt9050701',
      episodes: ['tt9050711', 'tt9050712'],
      date: '2024-05-01',
    }),
  )
  return fixture
}

test('each section is a timed part, and the same stats again come from the cache', async () => {
  const fixture = useFixture()
  const engine = engineOf(fixture)
  const request = { person: 'bruno', period: 'all' } as const

  const first = await timed(engine, request)
  expect(first.parts).toEqual([
    'filmSet',
    'totals',
    'ratings',
    'decades',
    'calendar',
    'genres',
    'countries',
    'languages',
    'crew',
    'mostWatchedFilms',
    'crowd',
    'progress',
    'themes',
    'shows',
  ])

  // Nothing timed: the kept result answers.
  const again = await timed(engine, request)
  expect(again).toEqual({ stats: first.stats, parts: [] })
})

test('a write reads the stats again', async () => {
  const fixture = useFixture()
  const engine = engineOf(fixture)
  const request = { person: 'bruno', period: 'all' } as const
  const before = await timed(engine, request)

  valueOf(
    await engine.run(
      personRate({
        person: 'bruno',
        ratings: [{ film: 'tt9000601', rating: 6 }],
        author: AUTHOR,
      }),
    ),
  )

  const after = await timed(engine, request)
  expect(after.parts).toContain('ratings')
  expect(after.stats.ratings.count).toBe(before.stats.ratings.count + 1)
  // A fresh engine on the same data reads the same.
  expect(after.stats).toEqual(await fixture.ok(personStats(request)))
})

test('the Séries tab reads her shows alone, the films tab her films alone', async () => {
  const fixture = await withOlga(useFixture())
  const engine = engineOf(fixture)
  const period = 'all'
  const all = await timed(engine, { person: 'olga', period })
  const shows = await timed(engine, { person: 'olga', period, kind: 'shows' })
  const films = await timed(engine, { person: 'olga', period, kind: 'films' })

  expect(all.stats.tabs).toEqual({ years: [2024], shows: true })
  expect(all.stats.totals.films).toBe(1)
  expect(all.stats.shows.episodes).toBe(2)

  // The shows as "Tudo" has them; the film sections are those of no film.
  expect(shows.stats).toMatchObject({
    kind: 'shows',
    shows: all.stats.shows,
    tabs: all.stats.tabs,
    totals: { films: 0, minutes: 0 },
    ratings: { count: 0 },
  })
  expect(shows.parts).toContain('shows')

  // The films as "Tudo" has them; no show is read beyond what the tabs say.
  const { shows: _shows, kind: _kind, ...filmSections } = all.stats
  expect(films.stats).toMatchObject({ ...filmSections, kind: 'films' })
  expect(films.stats.shows).toMatchObject({
    shows: 0,
    episodes: 0,
    years: [],
  })
  expect(films.parts).not.toContain('shows')
  expect(films.parts).toContain('showsPresence')
})

test('each film carries the Nota in force, as the Escala reads it', async () => {
  const fixture = useFixture()
  await fixture.ok(personCreate({ name: 'Olga' }))
  // O Farol de Areia rated twice: the later Nota is in force.
  const diary =
    'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n' +
    '2024-01-11,O Farol de Areia,2012,https://boxd.it/d1,1,,,2024-01-10\n' +
    '2024-03-06,O Farol de Areia,2012,https://boxd.it/d2,4.5,,,2024-03-05\n'
  await fixture.ok(
    importLetterboxd({
      person: 'olga',
      original: 'letterboxd-olga.zip',
      content: zipOf([['diary.csv', diary]]),
      author: AUTHOR,
    }),
    { FILMES_TMDB_CHAVE: 'chave-de-teste', FILMES_GRAVACOES: RECORDINGS },
  )

  const stats = await fixture.ok(personStats({ person: 'olga', period: 'all' }))

  expect(stats.ratings).toMatchObject({ count: 1, mean: 9 })
  expect(stats.decades).toEqual([
    {
      decade: 2010,
      films: 1,
      rated: 1,
      mean: 9,
      titles: [
        {
          filmId: 'tt9000101',
          title: 'O Farol de Areia',
          year: 2012,
          rating: 9,
        },
      ],
    },
  ])
  expect(stats.mostWatchedFilms).toMatchObject([
    { filmId: 'tt9000101', rating: 9, viewings: 2 },
  ])
  const behind = [
    ...stats.genres.mostWatched,
    ...stats.crew.directors.mostWatched,
  ].flatMap((item) => item.titles)
  expect(behind.length).toBeGreaterThan(0)
  for (const film of behind) expect(film.rating).toBe(9)
})

// Person rankings

// The rankings of the Estatísticas (#615, map #586): genres, countries,
// languages and crew of her films, most watched and highest rated, with
// the films behind each. Bruno's are counted by hand in
// tests/fixture/LEIAME.md ("Estatísticas").

const labels = (items: ReadonlyArray<{ readonly label: string }>) =>
  items.map((item) => item.label)

// personStats rankings:
test('directors: most watched by count, highest rated by mean of 3+ rated films', async () => {
  const fixture = useFixture()

  const { crew } = await fixture.ok(
    personStats({ person: 'bruno', period: 'all' }),
  )

  expect(crew.directors.mostWatched.map((d) => [d.label, d.films])).toEqual([
    ['Helena Prado', 3],
    ['Caio Brandão', 2],
    ['Marta Quintal', 2],
    ['Otávio Lins', 2],
    ['Rui Tavares', 2],
  ])
  // Otávio Lins has 2 rated films: in most watched, out of highest rated.
  expect(crew.directors.highestRated).toEqual([
    {
      key: 'Q9000001',
      label: 'Helena Prado',
      films: 3,
      rated: 3,
      // 10, 9 and 8 of 10.
      mean: 9,
      titles: [
        {
          filmId: 'tt9000101',
          title: 'O Farol de Areia',
          year: 2012,
          rating: 10,
        },
        { filmId: 'tt9000102', title: 'Maré Baixa', year: 2015, rating: 9 },
        {
          filmId: 'tt9000103',
          title: expect.any(String),
          year: expect.any(Number),
          rating: 8,
        },
      ],
    },
  ])
})
test("cast: an actor outside the first 3 IMDb credits doesn't count where IMDb credits the film", async () => {
  const fixture = useFixture()
  await fixture.ok(personCreate({ name: 'Olga' }))
  // Rita Lobo is in all three: Ponte Aérea has no IMDb credits, she is
  // 2nd in Voo Noturno and out of the first 3 of Escala em Lisboa.
  for (const film of ['tt9000201', 'tt9001902', 'tt9003501'])
    await fixture.ok(personSeen({ person: 'olga', film, author: AUTHOR }))

  const { crew } = await fixture.ok(
    personStats({ person: 'olga', period: 'all' }),
  )

  expect(crew.cast.mostWatched.map((a) => [a.label, a.films])).toEqual([
    ['Rita Lobo', 2],
  ])
  expect(crew.cast.mostWatched[0]?.titles.map((f) => f.filmId)).toEqual([
    'tt9000201',
    'tt9001902',
  ])
  expect(crew.cast.highestRated).toEqual([])
})
test("genres, countries and languages: Bruno's, in Portuguese", async () => {
  const fixture = useFixture()

  const { genres, countries, languages } = await fixture.ok(
    personStats({ person: 'bruno', period: 'all' }),
  )

  // Drama in 101, 102 and 103; Romance in 102; Crime in 103.
  expect(genres.mostWatched.map((g) => [g.label, g.films])).toEqual([
    ['Drama', 3],
    ['Crime', 1],
    ['Romance', 1],
  ])
  expect(genres.highestRated.map((g) => [g.key, g.mean])).toEqual([
    ['Drama', 9],
  ])
  // One country per film (#1155): Brasil in 101, 102 and 103 (10, 9, 8);
  // Portugal in 402 only, since Maré Baixa (102) is Brasil's.
  expect(countries.mostWatched.map((c) => [c.label, c.films])).toEqual([
    ['Brasil', 3],
    ['Portugal', 1],
  ])
  expect(labels(countries.highestRated)).toEqual(['Brasil'])
  // Português in 101, 102, 103 and 301 (10, 9, 8, 8); inglês in 201,
  // 202 and 401 (9, 8, 10); espanhol in 301.
  expect(languages.mostWatched.map((l) => [l.label, l.films])).toEqual([
    ['português', 4],
    ['inglês', 3],
    ['espanhol', 1],
  ])
  expect(languages.highestRated.map((l) => [l.label, l.mean])).toEqual([
    ['inglês', 9],
    ['português', 8.75],
  ])
})
test('most watched films: each film once and each Reprise again, from 2 viewings', async () => {
  const fixture = useFixture()
  await fixture.ok(personCreate({ name: 'Olga' }))
  // O Farol de Areia three times, Maré Baixa once with Rewatch=Yes and
  // Cidade de Vidro once.
  const diary =
    'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n' +
    '2024-01-11,O Farol de Areia,2012,https://boxd.it/d1,4.5,,,2024-01-10\n' +
    '2024-03-06,O Farol de Areia,2012,https://boxd.it/d2,,,,2024-03-05\n' +
    '2024-04-06,O Farol de Areia,2012,https://boxd.it/d4,,,,2024-04-05\n' +
    '2024-02-12,Maré Baixa,2015,https://boxd.it/d3,2,Yes,,2024-02-11\n' +
    '2024-03-12,Cidade de Vidro,2018,https://boxd.it/d5,,,,2024-03-12\n'
  await fixture.ok(
    importLetterboxd({
      person: 'olga',
      original: 'letterboxd-olga.zip',
      content: zipOf([['diary.csv', diary]]),
      author: AUTHOR,
    }),
    { FILMES_TMDB_CHAVE: 'chave-de-teste', FILMES_GRAVACOES: RECORDINGS },
  )

  const { mostWatchedFilms } = await fixture.ok(
    personStats({ person: 'olga', period: 'all' }),
  )

  expect(mostWatchedFilms).toEqual([
    {
      filmId: 'tt9000101',
      title: 'O Farol de Areia',
      year: 2012,
      rating: 9,
      viewings: 3,
    },
    {
      filmId: 'tt9000102',
      title: 'Maré Baixa',
      year: 2015,
      rating: 4,
      viewings: 2,
    },
  ])
})

// Themes

// The themes of the Estatísticas (#618, map #586): her films' own Tag
// Genome tags, by their pt-BR label, and the Climas, most watched and
// highest rated like the crew.

const counts = (
  items: ReadonlyArray<{ readonly label: string; readonly films: number }>,
) => items.map((item) => [item.label, item.films])

/** Olga, who saw `films`. */
const olgaSaw = async (fixture: Fixture, films: ReadonlyArray<string>) => {
  await fixture.ok(personCreate({ name: 'Olga' }))
  for (const film of films)
    await fixture.ok(personSeen({ person: 'olga', film, author: AUTHOR }))
}

// Escrever Cartas, Mesa de Domingo, Rascunho and Quase Igual: family,
// writers and bittersweet at 0.6 or more (tests/fixture/catalogo/genoma.csv).
const FAMILY_FILMS = ['tt9006701', 'tt9006711', 'tt9006712', 'tt9006714']

// personStats themes:
test('a film counts for its own genome tags, by the pt-BR label', async () => {
  const fixture = useFixture()
  await olgaSaw(fixture, FAMILY_FILMS)

  const { themes } = await fixture.ok(
    personStats({ person: 'olga', period: 'all' }),
  )

  expect(counts(themes.tags.mostWatched)).toEqual([
    ['família', 4],
    ['agridoce', 3],
    ['escritores', 3],
  ])
  expect(themes.tags.mostWatched[0]?.key).toBe('family')
})

test('two tags of one pt-BR label are one theme, each film once (#1239)', async () => {
  const fixture = useFixture()
  await olgaSaw(fixture, FAMILY_FILMS)
  const file = join(fixture.config, 'tag_labels.toml')
  writeFileSync(
    file,
    readFileSync(file, 'utf8').replace(
      '[writers]\nlabel = "escritores"\n',
      '[writers]\nlabel = "família"\n',
    ),
  )

  const { themes } = await fixture.ok(
    personStats({ person: 'olga', period: 'all' }),
  )

  expect(counts(themes.tags.mostWatched)).toEqual([
    ['família', 4],
    ['agridoce', 3],
  ])
})

test('a tag that is not one of the film’s own does not count for it', async () => {
  const fixture = useFixture()
  await olgaSaw(fixture, FAMILY_FILMS)
  // Only the first own tag: family for each film (its 0.9 stands further
  // above family's mean than writers' 0.85 above writers'), so writers,
  // at 0.6 or more in three of them, counts for none.
  const vars = weightsWith(
    fixture,
    'genome_own_tags = 30',
    'genome_own_tags = 1',
  )

  const { themes } = await fixture.ok(
    personStats({ person: 'olga', period: 'all' }),
    vars,
  )

  expect(counts(themes.tags.mostWatched)).toEqual([['família', 4]])
})

test('a tag without a pt-BR label, or hidden, is left out', async () => {
  const fixture = useFixture()
  // Drama Juvenil: teen 0.95 and boring 0.8, which the file hides.
  await olgaSaw(fixture, [...FAMILY_FILMS, 'tt9005604'])
  const file = join(fixture.config, 'tag_labels.toml')
  writeFileSync(
    file,
    readFileSync(file, 'utf8').replace('[family]\nlabel = "família"\n', ''),
  )

  const { themes } = await fixture.ok(
    personStats({ person: 'olga', period: 'all' }),
  )

  expect(counts(themes.tags.mostWatched)).toEqual([
    ['agridoce', 3],
    ['escritores', 3],
    ['adolescentes', 1],
  ])
})

test('the Climas count by the test of "só de um Clima"', async () => {
  const fixture = useFixture()
  // tt9006702 is a Comedy (pra rir); tt9001103 has feel-good 0.85 as its
  // own tag (leve) and suspense, which does not make it tenso: tenso keeps
  // only the IMDb Thriller.
  await olgaSaw(fixture, ['tt9006702', 'tt9006713', 'tt9001103'])

  const { themes } = await fixture.ok(
    personStats({ person: 'olga', period: 'all' }),
  )

  expect(counts(themes.moods.mostWatched)).toEqual([
    ['pra rir', 2],
    ['leve', 1],
  ])
  expect(themes.moods.highestRated).toEqual([])
})

test('a Pessoa without Já vistos has no themes', async () => {
  const fixture = useFixture()
  await fixture.ok(personCreate({ name: 'Olga' }))

  const { themes } = await fixture.ok(
    personStats({ person: 'olga', period: 'all' }),
  )

  expect(themes).toEqual({
    tags: { mostWatched: [], highestRated: [] },
    moods: { mostWatched: [], highestRated: [] },
  })
})

// Shows stats

// Séries de TV in the Estatísticas and the Retrospectiva (#629, map #586):
// her episode history (#513), apart from the films.

// Vila Serena (2019–2022, by Q9050901): T1E1 44min, T1E2 46, T2E1 47,
// T2E2 45, T3E1 52 (its last numbered), the special T0E1 60.
const VILA = 'tt9050701'
// O Vale Calado: T1E1 58min. Estação Norte (by Q9050901 too, no runtime
// of its own): T1E1 29min.
const VALE = 'tt9050702'
const ESTACAO = 'tt9050703'

const mark = (
  fixture: Fixture,
  show: string,
  episodes: ReadonlyArray<string>,
  date?: string,
) =>
  fixture.ok(
    markEpisodes({
      person: 'olga',
      show,
      episodes: [...episodes],
      ...(date === undefined ? {} : { date }),
    }),
  )

/** Olga watched all of Vila Serena in 2025, its special without a day,
 * the first episode of Estação Norte in 2024 and of O Vale Calado in
 * 2025. */
const withOlgaShows = async (fixture: Fixture) => {
  await fixture.ok(personCreate({ name: 'Olga' }))
  await mark(fixture, ESTACAO, ['tt9050731'], '2024-12-30')
  await mark(fixture, VILA, ['tt9050711'], '2025-01-05')
  await mark(fixture, VILA, ['tt9050712', 'tt9050713'], '2025-02-10')
  await mark(fixture, VILA, ['tt9050714'], '2025-03-01')
  await mark(fixture, VILA, ['tt9050715'], '2025-03-02')
  await mark(fixture, VILA, ['tt9050716'])
  await mark(fixture, VALE, ['tt9050721'], '2025-06-01')
  return fixture
}

test('a year counts her dated episodes of it, their time, the shows started and finished', async () => {
  const fixture = await withOlgaShows(useFixture())

  const stats = await fixture.ok(
    personStats({ person: 'olga', period: { year: 2025 } }),
  )

  expect(stats.shows).toMatchObject({
    shows: 2,
    episodes: 6,
    minutes: 44 + 46 + 47 + 45 + 52 + 58,
    withoutDuration: 0,
    started: 2,
    finished: [{ showId: VILA, title: 'Vila Serena', date: '2025-03-02' }],
  })
  expect(
    stats.shows.months
      .filter((m) => m.episodes > 0)
      .map((m) => [m.month, m.episodes]),
  ).toEqual([
    ['2025-01', 1],
    ['2025-02', 2],
    ['2025-03', 2],
    ['2025-06', 1],
  ])
  expect(stats.shows.months).toHaveLength(12)
  expect(
    stats.shows.mostWatched.map((s) => [s.title, s.episodes, s.minutes]),
  ).toEqual([
    ['Vila Serena', 5, 234],
    ['O Vale Calado', 1, 58],
  ])
  expect(stats.shows.mostWatched[0]).toMatchObject({
    year: 2019,
    endYear: 2022,
  })
  expect(stats.shows.creators.mostWatched.map((c) => [c.key, c.films])).toEqual(
    [['Q9050901', 1]],
  )
  // The films stay apart: no film, no hour of an episode.
  expect(stats.totals).toMatchObject({ films: 0, minutes: 0 })
  expect(stats.calendar.years).toEqual([])
})

test('all time counts every episode, the special without a day too, and her years', async () => {
  const fixture = await withOlgaShows(useFixture())

  const stats = await fixture.ok(personStats({ person: 'olga', period: 'all' }))

  expect(stats.shows).toMatchObject({
    shows: 3,
    episodes: 8,
    minutes: 234 + 60 + 29 + 58,
    started: 3,
    months: [],
    years: [
      { year: 2024, episodes: 1 },
      { year: 2025, episodes: 6 },
    ],
  })
  expect(stats.shows.finished.map((f) => f.showId)).toEqual([VILA])
  expect(stats.shows.creators.mostWatched.map((c) => [c.key, c.films])).toEqual(
    [['Q9050901', 2]],
  )
})

test('a year without her episodes has no show', async () => {
  const fixture = await withOlgaShows(useFixture())

  const stats = await fixture.ok(
    personStats({ person: 'olga', period: { year: 2023 } }),
  )

  expect(stats.shows).toMatchObject({
    shows: 0,
    episodes: 0,
    minutes: 0,
    started: 0,
    finished: [],
    mostWatched: [],
  })
})

test('the Retrospectiva is offered for a year with episodes only, and tells her shows', async () => {
  const fixture = await withOlgaShows(useFixture())
  const december = { FILMES_HOJE: '2026-12-02' }

  expect(await fixture.ok(yearsInReview({ person: 'olga' }), december)).toEqual(
    [2025, 2024],
  )
  const review = await fixture.ok(
    yearInReview({ person: 'olga', year: 2025 }),
    december,
  )
  expect(review.totals.films).toBe(0)
  expect(review.shows).toMatchObject({ shows: 2, episodes: 6, started: 2 })
  expect(review.shows.finished.map((f) => f.showId)).toEqual([VILA])
})

test('her Perfil shows her shows too', async () => {
  const fixture = useFixture()
  const signed = await fixture.ok(
    signIn({ sub: 'ana', email: 'ana@example.org', name: 'Ana' }),
  )
  if (signed.kind !== 'account') throw new Error('no account')
  await fixture.ok(
    markEpisodes({
      person: 'ana',
      show: VILA,
      episodes: ['tt9050711'],
      date: '2025-01-05',
    }),
  )

  const stats = await fixture.ok(
    publicStats({ handle: 'ana', viewer: null, period: { year: 2025 } }),
  )

  expect(stats.shows).toMatchObject({ shows: 1, episodes: 1, minutes: 44 })
})

test('the Galeria of a creator includes her shows', async () => {
  const fixture = useFixture()
  const result = await fixture.ok(
    browseCatalog({ kind: 'show', include: { people: ['Q9050901'] } }),
  )
  expect(result.films.map((f) => f.id).sort()).toEqual([VILA, ESTACAO])
})

// Diary viewings

// Diário entries as Assistidas (#630, map #586), as the watches of the
// Histórico they became (#1744): an entry with a watch day is an Assistida
// on that day, its Revisão a Reprise; "não lembro" is a Já visto only. A
// private entry counts in her own stats, not in the public ones.

const DIARY_VIEWINGS_AUTHOR = { name: 'Ana', email: 'ana@example.org' }

/** A new Conta and her own Pessoa. */
const signUp = async (fixture: Fixture, sub: string, name: string) => {
  const result = await fixture.ok(
    signIn({ sub, email: `${sub}@example.org`, name }),
  )
  if (result.kind !== 'account') throw new Error('no account')
  const as: RunOptions = {
    account: result.account,
    owner: result.login.person,
  }
  return { person: result.login.person, as }
}

/** Ana's Diário: O Farol de Areia on 2024-01-01 and again, a Revisão, on
 * 2024-03-05; Maré Baixa privately on 2024-01-09; Cidade de Vidro without a
 * day. */
const withAnaDiary = async (fixture: Fixture) => {
  const ana = await signUp(fixture, 'ana', 'Ana')
  const add = (id: string, fields: LegacyEntry) =>
    legacyEntry(fixture.docs, ana.person, id, fields)
  add('2024-01-01-1', { film: 'tt9000101', watched: '2024-01-01', rating: 8 })
  add('2024-03-05-1', {
    film: 'tt9000101',
    watched: '2024-03-05',
    rewatched: true,
  })
  add('2024-01-09-1', {
    film: 'tt9000102',
    watched: '2024-01-09',
    private: true,
  })
  add('2024-01-10-1', { film: 'tt9000103', watched: null })
  await fixture.ok(reloadData)
  return { fixture, person: ana.person }
}

test('a Diário entry with a day is an Assistida in her year calendar', async () => {
  const { fixture, person } = await withAnaDiary(useFixture())

  const { calendar, totals } = await fixture.ok(
    personStats({ person, period: { year: 2024 } }),
  )

  expect(calendar.days).toEqual([
    { date: '2024-01-01', viewings: 1 },
    { date: '2024-01-09', viewings: 1 },
    { date: '2024-03-05', viewings: 1 },
  ])
  // The Revisão of 2024-03-05 is the Reprise; "não lembro" lands in no year.
  expect(calendar.repeats).toEqual({ first: 2, repeats: 1 })
  expect(calendar.years).toEqual([2024])
  // O Farol de Areia (112 min) twice and Maré Baixa (98 min).
  expect(totals).toMatchObject({ films: 2, minutes: 112 * 2 + 98 })

  // All time, the undated entry is still a Já visto.
  const all = await fixture.ok(personStats({ person, period: 'all' }))
  expect(all.totals.films).toBe(3)
})

test('a private Diário entry is out of the public stats', async () => {
  const { fixture, person } = await withAnaDiary(useFixture())

  const year = await fixture.ok(
    personStats({ person, period: { year: 2024 }, audience: 'public' }),
  )
  const all = await fixture.ok(
    personStats({ person, period: 'all', audience: 'public' }),
  )

  expect(year.calendar.days).toEqual([
    { date: '2024-01-01', viewings: 1 },
    { date: '2024-03-05', viewings: 1 },
  ])
  expect(year.totals).toMatchObject({ films: 1, minutes: 112 * 2 })
  expect(year.calendar.years).toEqual([2024])
  // Maré Baixa is a Já visto only through the private entry.
  expect(all.totals.films).toBe(2)
})

/** Ana's Letterboxd diary: O Farol de Areia on 2024-01-10 and Maré Baixa on
 * 2024-02-11. */
const anaLetterboxd = () =>
  zipOf([
    [
      'diary.csv',
      'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n' +
        '2024-01-11,O Farol de Areia,2012,https://boxd.it/a1,4.5,,,2024-01-10\n' +
        '2024-02-12,Maré Baixa,2015,https://boxd.it/a2,2,,,2024-02-11\n',
    ],
  ])

test('a former Diário entry without the Revisão on an imported film is the same viewing', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  await fixture.ok(
    importLetterboxd({
      person: ana.person,
      original: 'letterboxd-ana.zip',
      content: anaLetterboxd(),
      author: DIARY_VIEWINGS_AUTHOR,
    }),
    TMDB_ON,
    ana.as,
  )
  const add = async (id: string, fields: LegacyEntry) => {
    legacyEntry(fixture.docs, ana.person, id, fields)
    await fixture.ok(reloadData)
  }
  // She rated both in the Diário, the day left blank (today): no Revisão.
  await add('2026-11-20-1', {
    film: 'tt9000101',
    watched: '2026-11-20',
    rating: 9,
  })
  await add('2026-11-20-2', {
    film: 'tt9000102',
    watched: '2026-11-20',
    rating: 5,
  })

  const all = await fixture.ok(
    personStats({ person: ana.person, period: 'all' }),
  )
  expect(all.mostWatchedFilms).toEqual([])
  expect(all.calendar.repeats).toEqual({ first: 2, repeats: 0 })
  expect(all.totals).toMatchObject({ films: 2, minutes: 112 + 98 })

  // A Revisão is a second viewing, and a Reprise.
  await add('2026-11-20-3', {
    film: 'tt9000101',
    watched: '2024-06-01',
    rewatched: true,
    created: '2026-11-20',
  })
  const again = await fixture.ok(
    personStats({ person: ana.person, period: 'all' }),
  )
  expect(again.calendar.repeats).toEqual({ first: 2, repeats: 1 })
  expect(
    again.mostWatchedFilms.map((film) => [film.filmId, film.viewings]),
  ).toEqual([['tt9000101', 2]])
})

test('a Calendário bar opens every film behind it, past [stats] max_films (#1724)', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  // Twelve films in June 2025, more than the 10 of [stats] max_films.
  const films = [
    'tt9000101',
    'tt9000102',
    'tt9000103',
    'tt9000104',
    'tt9000105',
    'tt9000201',
    'tt9000202',
    'tt9000203',
    'tt9000301',
    'tt9000302',
    'tt9000303',
    'tt9000401',
  ]
  for (const [i, film] of films.entries()) {
    const day = `2025-06-${String(i + 1).padStart(2, '0')}`
    legacyEntry(fixture.docs, ana.person, `${day}-1`, { film, watched: day })
  }
  await fixture.ok(reloadData)

  const { calendar } = await fixture.ok(
    personStats({ person: ana.person, period: { year: 2025 } }),
  )

  // All twelve, the last watched first.
  expect(calendar.titles.months['2025-06']?.map((f) => f.filmId)).toEqual(
    films.toReversed(),
  )
  expect(
    calendar.titles.weekdays
      .flat()
      .map((f) => f.filmId)
      .toSorted(),
  ).toEqual(films)
})
// Crowd

// The crowd section of the Estatísticas (#616, map #586): her Escala's
// Notas on 1 to 10 against each film's IMDb rating. The differences are
// counted by hand in tests/fixture/LEIAME.md ("Estatísticas").

// personStats crowd:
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
