// Séries de TV in the Estatísticas and the Retrospectiva (#629, map #586):
// her episode history (#513), apart from the films.
import { expect, test } from 'vite-plus/test'
import {
  browseCatalog,
  markEpisodes,
  personCreate,
  personStats,
  publicStats,
  signIn,
  yearInReview,
  yearsInReview,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'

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
