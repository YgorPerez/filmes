// The Galeria's editorial shelves (#658, map #461): a curated list, an award
// (won or nominated) and the top rated are filters of `browseCatalog`, and
// `browseOptions` lists them with their films. The fixture's awards and
// curated lists live in their own folders, appended to a private copy of
// the catalog as in their signal's tests.
import { appendFileSync, cpSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vite-plus/test'
import {
  browseCatalog,
  browseOptions,
  rebuild,
  type BrowseRequest,
} from '../src/index.ts'
import { weightsWith } from './recommendation/support.ts'
import { ROOT, useFixture, type Fixture } from './fixture.ts'

const errorOf = (outcome: { exitCode: number; output: unknown }) =>
  (outcome.output as { error: { code: string; message: string } }).error

/** The fixture with the films of `tests/fixture/awards` and
 * `tests/fixture/curated_lists`. */
async function withShelves(fixture: Fixture): Promise<Fixture> {
  const catalog = join(fixture.root, 'catalog')
  cpSync(join(ROOT, 'tests/fixture/catalogo'), catalog, { recursive: true })
  for (const folder of ['awards', 'curated_lists'])
    for (const file of ['filmes.csv', 'entidades.csv', 'arestas.csv']) {
      const csv = readFileSync(
        join(ROOT, 'tests/fixture', folder, file),
        'utf8',
      )
      const target = join(catalog, file)
      // Both folders name the Palme d'Or: an entity enters once.
      const there = new Set(readFileSync(target, 'utf8').split('\n'))
      const rows = csv
        .split('\n')
        .slice(1)
        .filter((row) => row !== '' && !there.has(row))
      appendFileSync(target, rows.map((row) => `${row}\n`).join(''))
    }
  await fixture.ok(rebuild, { FILMES_CATALOGO: catalog })
  return fixture
}

const ids = async (fixture: Fixture, request: BrowseRequest) =>
  (await fixture.ok(browseCatalog(request))).films.map((f) => f.id).sort()

describe('a curated list', () => {
  test('keeps the films in it, the top prize of the festival included', async () => {
    const fixture = await withShelves(useFixture())

    expect(await ids(fixture, { curatedList: 'Q1204187' })).toEqual([
      'tt9041101',
    ])
    // A Palma, nominated to the Palme d'Or, competed in Cannes too.
    expect(await ids(fixture, { curatedList: 'Q42369' })).toEqual([
      'tt9041101',
      'tt9041103',
    ])
  })

  test('outside curated_lists.toml is invalid_usage', async () => {
    const fixture = useFixture()

    const outcome = await fixture.run(
      browseCatalog({ curatedList: 'Q9041100' }),
    )

    expect(errorOf(outcome).code).toBe('invalid_usage')
  })
})

describe('an award', () => {
  test('a nominee passes nominated but not won', async () => {
    const fixture = await withShelves(useFixture())

    const palme = (awardStatus: 'won' | 'nominated') =>
      ids(fixture, { award: 'Q179808', awardStatus })

    expect(await palme('nominated')).toEqual([
      'tt9028101',
      'tt9028102',
      'tt9041103',
    ])
    expect(await palme('won')).toEqual([])
  })

  test('won is the default, and a winner is a nominee too', async () => {
    const fixture = await withShelves(useFixture())

    expect(await ids(fixture, { award: 'Q102427' })).toEqual(['tt9028101'])
    expect(
      await ids(fixture, { award: 'Q102427', awardStatus: 'nominated' }),
    ).toEqual(['tt9028101'])
  })

  test('outside awards.toml is invalid_usage', async () => {
    const fixture = useFixture()

    const outcome = await fixture.run(browseCatalog({ award: 'Q9000281' }))

    expect(errorOf(outcome).code).toBe('invalid_usage')
  })
})

test('the top rated: the [stats] top_rated_size highest IMDb ratings among the films with top_rated_min_votes votes', async () => {
  const fixture = useFixture()
  const vars = weightsWith(
    fixture,
    'top_rated_min_votes = 25000',
    'top_rated_min_votes = 1000',
    [['top_rated_size = 250', 'top_rated_size = 3']],
  )

  const page = await fixture.ok(
    browseCatalog({ topRated: true, sort: 'rating' }),
    vars,
  )
  const everyRated = await fixture.ok(
    browseCatalog({ minVotes: 1000, sort: 'rating', limit: 3 }),
    vars,
  )

  expect(page.total).toBe(3)
  expect(page.films.map((f) => f.id)).toEqual(everyRated.films.map((f) => f.id))
  expect(page.films.every((f) => f.rating !== null && f.votes >= 1000)).toBe(
    true,
  )
})

test('browseOptions: the curated lists and the awards with their films, and the top rated', async () => {
  const fixture = await withShelves(useFixture())

  const options = await fixture.ok(browseOptions)

  // In the config's order, a list or an award with no film too: a link
  // to it still names it in the filters.
  expect(options.curatedLists).toEqual([
    { id: 'Q1204187', label: 'Criterion Collection', films: 1 },
    { id: 'Q42369', label: 'Competição de Cannes', films: 2 },
    { id: 'Q130871', label: 'Competição de Berlim', films: 0 },
    { id: 'Q49024', label: 'Competição de Veneza', films: 1 },
  ])
  expect(options.awards.slice(0, 3)).toEqual([
    { id: 'Q102427', label: 'Oscar de melhor filme', won: 1, nominated: 1 },
    {
      id: 'Q105304',
      label: 'Oscar de melhor filme internacional',
      won: 0,
      nominated: 0,
    },
    { id: 'Q179808', label: 'Palma de Ouro', won: 0, nominated: 3 },
  ])
  expect(options.awards).toHaveLength(6)
  expect(options.topRated).toEqual({ size: 250, minVotes: 25000 })
})
