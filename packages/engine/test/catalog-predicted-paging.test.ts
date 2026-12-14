// Paging the Galeria's Nota prevista order (#1723): the cursor is the place
// in a total order (the safe score, then the votes, then the id), so the
// pages never repeat nor skip a film, also when the ranking moved between
// two pages.
import { onTestFinished, describe, expect, test } from 'vite-plus/test'
import {
  browseCatalog,
  computePredictions,
  makeEngine,
  personRate,
  type BrowseFilm,
  type BrowseRequest,
  type Engine,
  type Outcome,
} from '../src/index.ts'
import { useFixture, type Fixture } from './fixture.ts'
import { tasteWeights } from './recommendation/support.ts'
import { RECORDED } from './sources/support.ts'

const engineOf = (fixture: Fixture) => {
  const vars = { ...fixture.vars, ...RECORDED, ...tasteWeights(fixture, 3, 5) }
  const engine = makeEngine(vars, { predictions: () => {} })
  onTestFinished(() => engine.dispose())
  return engine
}

const ok = async <A>(running: Promise<Outcome<A>>): Promise<A> => {
  const outcome = await running
  if (outcome.exitCode !== 0) throw new Error(JSON.stringify(outcome))
  return outcome.output
}

const page = (engine: Engine, request: BrowseRequest) =>
  ok(engine.run(browseCatalog(request)))

/** Every page of `request`, `limit` films at a time. */
async function walk(engine: Engine, request: BrowseRequest, limit: number) {
  const films: BrowseFilm[] = []
  let cursor: string | undefined
  for (;;) {
    const read = await page(engine, { ...request, limit, cursor })
    films.push(...read.films)
    if (read.next === null) return films
    cursor = read.next
  }
}

const ids = (films: ReadonlyArray<BrowseFilm>) => films.map((f) => f.id)

const request: BrowseRequest = {
  sort: 'predicted',
  person: 'bruno',
  seen: 'unseen',
}

describe('the Nota prevista order, a page at a time', () => {
  test('small pages give every film once, as one big page does', async () => {
    const engine = engineOf(useFixture())
    await ok(engine.run(computePredictions({ person: 'bruno' })))

    const whole = await walk(engine, request, 60)
    const paged = await walk(engine, request, 2)
    const { total } = await page(engine, request)

    expect(new Set(ids(paged)).size).toBe(paged.length)
    expect(ids(paged)).toEqual(ids(whole))
    expect(paged).toHaveLength(total)
  })

  test('a Nota given between two pages skips no film after the cursor', async () => {
    const engine = engineOf(useFixture())
    await ok(engine.run(computePredictions({ person: 'bruno' })))
    const first = await page(engine, { ...request, limit: 3 })
    const rated = first.films[0]!

    await ok(
      engine.run(
        personRate({
          person: 'bruno',
          ratings: [{ film: rated.id, rating: 8 }],
        }),
      ),
    )
    const rest: BrowseFilm[] = []
    let cursor = first.next ?? undefined
    while (cursor !== undefined) {
      const read = await page(engine, { ...request, limit: 3, cursor })
      rest.push(...read.films)
      cursor = read.next ?? undefined
    }
    const whole = await walk(engine, request, 60)

    // The set in use is the same (a new run was only asked for): the films
    // after the first page are the ranking's after them, none skipped.
    const shown = new Set(ids(first.films))
    expect(ids(rest)).toEqual(ids(whole).filter((id) => !shown.has(id)))
  })

  test('a run that ends between two pages repeats no film', async () => {
    const engine = engineOf(useFixture())
    const computing = await page(engine, { ...request, limit: 3 })
    expect(computing.predicted).toEqual({ computing: true })

    await ok(engine.run(computePredictions({ person: 'bruno' })))
    const rest: BrowseFilm[] = []
    let cursor = computing.next ?? undefined
    while (cursor !== undefined) {
      const read = await page(engine, { ...request, limit: 3, cursor })
      rest.push(...read.films)
      cursor = read.next ?? undefined
    }
    const all = [...ids(computing.films), ...ids(rest)]

    expect(new Set(all).size).toBe(all.length)
    expect(all).toHaveLength(computing.total)
  })
})
