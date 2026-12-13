// Mais novos and Mais antigos by the release date (#1701), and Wikidata's
// year over an IMDb year more than one year after the earliest release.
// The films are added to a copy of the fixture's catalog, in 2025, where
// the fixture has none.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vite-plus/test'
import { browseCatalog, filmPage, type BrowseRequest } from '../src/index.ts'
import { ROOT, useFixture, type Fixture } from './fixture.ts'
import { titledCatalog } from './titled-catalog.ts'

const CATALOG = join(ROOT, 'tests/fixture/catalogo')
const catalogFile = (file: string) => readFileSync(join(CATALOG, file), 'utf8')

/** Id, title, IMDb year, votes and release date ('' for none). */
const FILMS = [
  ['tt9170101', 'Estreia de Dezembro', 2025, 100, '2025-12-10'],
  ['tt9170102', 'Estreia de Maio', 2025, 5000, '2025-05-18'],
  ['tt9170103', 'Só o Ano, Popular', 2025, 9000, ''],
  ['tt9170104', 'Só o Ano', 2025, 200, '2025'],
  ['tt9170105', 'Maio, Menos Votos', 2025, 300, '2025-05-18'],
  ['tt9170106', 'Ano Errado', 2026, 400, '1991-03-02'],
  ['tt9170107', 'Um Ano Antes', 2025, 600, '2024-11-30'],
  ['tt9170108', 'Estreia Depois', 2020, 700, '2023-01-05'],
] as const

const withReleases = (fixture: Fixture) =>
  titledCatalog(fixture, {
    files: {
      'filmes.csv':
        catalogFile('filmes.csv') +
        FILMS.map(
          ([id, title, year, votes]) =>
            `${id},${title.includes(',') ? `"${title}"` : title},${year},95,${votes},,film,\n`,
        ).join(''),
      'estreias.csv':
        catalogFile('estreias.csv') +
        FILMS.filter(([, , , , date]) => date !== '')
          .map(([id, , , , date]) => `${id},${date}\n`)
          .join(''),
    },
  })

const ids = async (
  fixture: Fixture,
  vars: Awaited<ReturnType<typeof withReleases>>,
  request: BrowseRequest,
) =>
  (await fixture.ok(browseCatalog({ ...request, limit: 60 }), vars)).films.map(
    (film) => film.id,
  )

test('Mais novos: in a year, the dated films newest first, then the year-only ones, ties by votes', async () => {
  const fixture = useFixture()
  const vars = await withReleases(fixture)

  expect(await ids(fixture, vars, { sort: 'year', since: 2025 })).toEqual([
    'tt9170101',
    'tt9170102',
    'tt9170105',
    'tt9170107',
    'tt9170103',
    'tt9170104',
  ])
})

test('Mais antigos is the reverse, ties still by votes', async () => {
  const fixture = useFixture()
  const vars = await withReleases(fixture)

  expect(await ids(fixture, vars, { sort: 'oldest', since: 2025 })).toEqual([
    'tt9170103',
    'tt9170104',
    'tt9170107',
    'tt9170102',
    'tt9170105',
    'tt9170101',
  ])
})

test('pages of the release order neither repeat nor skip', async () => {
  const fixture = useFixture()
  const vars = await withReleases(fixture)
  const paged = async (sort: 'year' | 'oldest', limit: number) => {
    const films: string[] = []
    let cursor: string | undefined
    for (;;) {
      const page = await fixture.ok(
        browseCatalog({ sort, limit, cursor }),
        vars,
      )
      films.push(...page.films.map((film) => film.id))
      if (page.next === null) return films
      cursor = page.next
    }
  }

  for (const sort of ['year', 'oldest'] as const) {
    const whole = await paged(sort, 60)
    expect(whole).toHaveLength(128)
    expect(await paged(sort, 7)).toEqual(whole)
  }
})

test("an IMDb year more than one year after the release takes Wikidata's year", async () => {
  const fixture = useFixture()
  const vars = await withReleases(fixture)

  const page = await fixture.ok(
    browseCatalog({ since: 1991, until: 1991, limit: 60 }),
    vars,
  )
  expect(page.films.map((film) => [film.id, film.year])).toEqual([
    ['tt9170106', 1991],
  ])
  expect((await fixture.ok(filmPage({ id: 'tt9170106' }), vars))?.year).toBe(
    1991,
  )
})

test('an IMDb year one year after the release, or before it, stays', async () => {
  const fixture = useFixture()
  const vars = await withReleases(fixture)

  const years = new Map(
    (
      await fixture.ok(
        browseCatalog({ since: 2020, until: 2025, limit: 60 }),
        vars,
      )
    ).films.map((film) => [film.id, film.year]),
  )
  expect(years.get('tt9170107')).toBe(2025)
  expect(years.get('tt9170108')).toBe(2020)
})
