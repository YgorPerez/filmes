// The Galeria's orders of #1543, on the fixture's 120 films: Mais antigos
// (by year here; in a year, by the release date of #1701),
// Mais curtos and Mais longos (a film with no runtime last: Ficha Vazia and
// Rolo Perdido have none), and the Pessoa's Nota prevista among the 500
// most voted films that pass the filters and she has not rated, a film
// with none last.
import { describe, expect, test } from 'vite-plus/test'
import {
  browseCatalog,
  personView,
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

/** The films the Pessoa has a Nota on. */
async function ratedBy(fixture: Fixture, person: string) {
  const view = await fixture.ok(personView(person))
  return new Set((view?.ratings ?? []).map((r) => r.filmId))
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
    // In a year, the release date orders (#1701, in its own test).
    const years = films.map((f) => f.year ?? 99999)
    expect(years).toEqual(years.toSorted((a, b) => a - b))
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

    const rated = await ratedBy(fixture, 'bruno')
    expect(rated.size).toBeGreaterThan(0)
    expect(page.predicted).toEqual({ among: 120 - rated.size })
    expect(page.total).toBe(120 - rated.size)
    expect(films).toHaveLength(120 - rated.size)
    expect(films.some((f) => rated.has(f.id))).toBe(false)
    const values = films.map((f) => f.predicted ?? null)
    const known = values.filter((v): v is number => v !== null)
    expect(known.length).toBeGreaterThan(0)
    expect(known).toEqual(known.toSorted((a, b) => b - a))
    expect(values.slice(known.length).every((v) => v === null)).toBe(true)
    const theirs = recommendation.films.flatMap((film) => {
      const value = film.predictedRating?.['bruno']?.value
      return value === undefined || rated.has(film.id)
        ? []
        : [[film.id, value] as const]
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
    const rated = await ratedBy(fixture, 'bruno')
    const pool = dramas.films.filter((f) => !rated.has(f.id))

    expect(page.predicted).toEqual({ among: pool.length })
    expect(page.total).toBe(pool.length)
    const poolIds = new Set(pool.map((f) => f.id))
    expect(page.films.every((f) => poolIds.has(f.id))).toBe(true)
  })

  test('without a person, the logged-in Dono', async () => {
    const fixture = useFixture()

    const page = await fixture.ok(browseCatalog({ sort: 'predicted' }))
    const rated = (await ratedBy(fixture, 'bruno')).size

    expect(page.predicted?.among).toBe(120 - rated)
    expect(page.films).toHaveLength(24)
  })
})
