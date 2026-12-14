// Diário entries as Assistidas (#630, map #586), as the watches of the
// Histórico they became (#1744): an entry with a watch day is an Assistida
// on that day, its Revisão a Reprise; "não lembro" is a Já visto only. A
// private entry counts in her own stats, not in the public ones.
import { expect, test } from 'vite-plus/test'
import {
  importLetterboxd,
  personStats,
  reloadData,
  signIn,
  type RunOptions,
  type Vars,
} from '../../src/index.ts'
import { legacyEntry, type LegacyEntry } from '../social/watch.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { zipOf } from '../imports/zip.ts'
import { RECORDINGS } from '../sources/support.ts'

const AUTHOR = { name: 'Ana', email: 'ana@example.org' }
const TMDB_ON: Vars = {
  FILMES_TMDB_CHAVE: 'chave-de-teste',
  FILMES_GRAVACOES: RECORDINGS,
}

/** A new Conta and her own Pessoa. */
const signUp = async (fixture: Fixture, sub: string, name: string) => {
  const result = await fixture.ok(
    signIn({ sub, email: `${sub}@example.org`, name }),
  )
  if (result.kind !== 'account') throw new Error('no account')
  const as: RunOptions = { account: result.account, owner: result.login.person }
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
      author: AUTHOR,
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
