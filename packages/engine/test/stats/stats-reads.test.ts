// How the Estatísticas are read (#1085, map #1070): through the cache of
// results while the data is the same, each section a timed part of the
// call, and only the sections of the kind the page counts.
import { expect, onTestFinished, test } from 'vite-plus/test'
import {
  importLetterboxd,
  makeEngine,
  markEpisodes,
  personCreate,
  personRate,
  personStats,
  type Engine,
  type Outcome,
  type PersonStatsRequest,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { zipOf } from '../imports/zip.ts'
import { RECORDINGS } from '../sources/support.ts'

const AUTHOR = { name: 'Dono', email: 'dono@example.org' }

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
  expect(films.stats.shows).toMatchObject({ shows: 0, episodes: 0, years: [] })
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
