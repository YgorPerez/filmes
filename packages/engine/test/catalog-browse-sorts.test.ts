// The Galeria's orders of #1543, on the fixture's 120 films: Mais antigos,
// Mais curtos and Mais longos (a film with no runtime last: Ficha Vazia and
// Rolo Perdido have none), and the Pessoa's Nota prevista among the 500
// most voted films that pass the filters, a film with none last.
import { describe, expect, test } from 'vite-plus/test'
import {
  browseCatalog,
  recommend,
  type BrowseFilm,
  type BrowseRequest,
} from '../src/index.ts'
import { useFixture, type Fixture } from './fixture.ts'
import { tasteWeights } from './recommendation/support.ts'

type Vars = Parameters<Fixture['ok']>[1]

/** Every page of `request`, followed by its cursor. */
async function all(fixture: Fixture, request: BrowseRequest, vars?: Vars) {
  const films: BrowseFilm[] = []
  let cursor: string | undefined
  for (;;) {
    const page = await fixture.ok(
      browseCatalog({ ...request, limit: 60, cursor }),
      vars,
    )
    films.push(...page.films)
    if (page.next === null) return films
    cursor = page.next
  }
}

const byKey =
  (key: (film: BrowseFilm) => number, desc: boolean) =>
  (a: BrowseFilm, b: BrowseFilm) =>
    (desc ? key(b) - key(a) : key(a) - key(b)) || a.id.localeCompare(b.id)

describe('the SQL orders of #1543', () => {
  test('Mais antigos goes from the oldest year', async () => {
    const fixture = useFixture()

    const films = await all(fixture, { sort: 'oldest' })

    expect(films).toHaveLength(120)
    expect(films.map((f) => f.id)).toEqual(
      films.toSorted(byKey((f) => f.year ?? 99999, false)).map((f) => f.id),
    )
    expect(films[0]?.year).toBeLessThan(films.at(-1)?.year ?? 0)
  })

  test('Mais curtos goes from the shortest, a film with no runtime last', async () => {
    const fixture = useFixture()

    const films = await all(fixture, { sort: 'shortest' })

    expect(films.map((f) => f.id)).toEqual(
      films.toSorted(byKey((f) => f.runtime ?? 99999, false)).map((f) => f.id),
    )
    expect(films.slice(-2).map((f) => f.runtime)).toEqual([null, null])
  })

  test('Mais longos goes from the longest, a film with no runtime last', async () => {
    const fixture = useFixture()

    const films = await all(fixture, { sort: 'longest' })

    expect(films.map((f) => f.id)).toEqual(
      films.toSorted(byKey((f) => f.runtime ?? -1, true)).map((f) => f.id),
    )
    expect(films.slice(-2).map((f) => f.runtime)).toEqual([null, null])
  })
})

describe('Nota prevista', () => {
  test("ranks by the Pessoa's Nota prevista, the Recomendação's, a film with none last", async () => {
    const fixture = useFixture()
    const vars = tasteWeights(fixture, 3, 5)

    const page = await fixture.ok(
      browseCatalog({ sort: 'predicted', person: 'bruno', limit: 60 }),
      vars,
    )
    const films = await all(
      fixture,
      { sort: 'predicted', person: 'bruno' },
      vars,
    )
    const recommendation = await fixture.ok(
      recommend({ attendees: ['bruno'], count: 50 }),
      vars,
    )

    expect(page.predicted).toEqual({ among: 120 })
    expect(films).toHaveLength(120)
    const values = films.map((f) => f.predicted ?? null)
    const known = values.filter((v): v is number => v !== null)
    expect(known.length).toBeGreaterThan(0)
    expect(known).toEqual(known.toSorted((a, b) => b - a))
    expect(values.slice(known.length).every((v) => v === null)).toBe(true)
    const theirs = recommendation.films.flatMap((film) => {
      const value = film.predictedRating?.['bruno']?.value
      return value === undefined ? [] : [[film.id, value] as const]
    })
    expect(theirs.length).toBeGreaterThan(0)
    const off = theirs.map(([id, value]) =>
      Math.abs((films.find((f) => f.id === id)?.predicted ?? -1) - value),
    )
    expect(Math.max(...off)).toBeLessThan(0.006)
  })
})

describe('Nota prevista, its reach', () => {
  test('ranks only among the films that pass the filters, and says how many', async () => {
    const fixture = useFixture()
    const vars = tasteWeights(fixture, 3, 5)

    const page = await fixture.ok(
      browseCatalog({
        sort: 'predicted',
        person: 'bruno',
        genres: ['Drama'],
      }),
      vars,
    )
    const dramas = await fixture.ok(
      browseCatalog({ genres: ['Drama'], limit: 60 }),
    )

    expect(page.predicted).toEqual({ among: dramas.total })
    expect(page.total).toBe(dramas.total)
    const dramaIds = new Set(dramas.films.map((f) => f.id))
    expect(page.films.every((f) => dramaIds.has(f.id))).toBe(true)
  })

  test('without a person, the logged-in Dono', async () => {
    const fixture = useFixture()

    const page = await fixture.ok(browseCatalog({ sort: 'predicted' }))

    expect(page.predicted?.among).toBe(120)
    expect(page.films).toHaveLength(24)
  })
})
