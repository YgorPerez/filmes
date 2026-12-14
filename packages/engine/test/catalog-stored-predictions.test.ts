// The Notas previstas stored in the cache database (#1703): computed all at
// once for every film, kept per Pessoa by the Catálogo and a hash of her
// Notas, and read by the Galeria's Nota prevista order, the Lançamentos and
// the Aposta shelf. The app computes them in the admin worker; an engine
// with no one to hand the job to computes them in the call.
import { onTestFinished, describe, expect, test } from 'vite-plus/test'
import {
  browseCatalog,
  computePredictions,
  makeEngine,
  personRate,
  releases,
  shelves,
  type BrowseFilm,
  type BrowseRequest,
  type Engine,
  type Outcome,
} from '../src/index.ts'
import { useFixture, type Fixture } from './fixture.ts'
import { tasteWeights } from './recommendation/support.ts'
import { RECORDED } from './sources/support.ts'

/** An engine whose stored predictions are asked of a worker that only
 * writes down who asked. */
const withJobs = (fixture: Fixture) => {
  const asked: string[] = []
  const vars = { ...fixture.vars, ...RECORDED, ...tasteWeights(fixture, 3, 5) }
  const engine = makeEngine(vars, {
    predictions: (person) => asked.push(person),
  })
  onTestFinished(() => engine.dispose())
  return { engine, asked }
}

const ok = async <A>(running: Promise<Outcome<A>>): Promise<A> => {
  const outcome = await running
  if (outcome.exitCode !== 0) throw new Error(JSON.stringify(outcome))
  return outcome.output
}

/** Every page of `request` on `engine`. */
async function all(engine: Engine, request: BrowseRequest) {
  const films: BrowseFilm[] = []
  let cursor: string | undefined
  for (;;) {
    const page = await ok(
      engine.run(browseCatalog({ ...request, limit: 60, cursor })),
    )
    films.push(...page.films)
    if (page.next === null) return films
    cursor = page.next
  }
}

describe('the Nota prevista order before the first run ends', () => {
  test('shows the most voted, says it is computing and asks for the run', async () => {
    const fixture = useFixture()
    const { engine, asked } = withJobs(fixture)

    const page = await ok(
      engine.run(browseCatalog({ sort: 'predicted', person: 'bruno' })),
    )
    const votes = await fixture.ok(browseCatalog({}))

    expect(page.predicted).toEqual({ computing: true })
    expect(page.films.map((f) => f.id)).toEqual(votes.films.map((f) => f.id))
    expect(page.films.every((f) => f.predicted === undefined)).toBe(true)
    expect(asked).toEqual(['bruno'])
  })
})

describe('the stored set', () => {
  test('once computed, the order ranks every film with a Nota prevista, the rest last', async () => {
    const fixture = useFixture()
    const { engine, asked } = withJobs(fixture)

    await ok(engine.run(computePredictions({ person: 'bruno' })))
    const first = await ok(
      engine.run(browseCatalog({ sort: 'predicted', person: 'bruno' })),
    )
    const films = await all(engine, { sort: 'predicted', person: 'bruno' })

    expect(asked).toEqual([])
    expect(first.predicted).toEqual({ computing: false })
    expect(films).toHaveLength(first.total)
    const known = films.filter((f) => f.predicted != null)
    expect(known.length).toBeGreaterThan(0)
    const safe = known.map((f) => f.safe ?? 0)
    expect(safe).toEqual(safe.toSorted((a, b) => b - a))
    expect(films.slice(known.length).every((f) => f.predicted === null)).toBe(
      true,
    )
  })
})

describe('the stored set', () => {
  test('a new Nota of hers asks for another run and keeps the set in use', async () => {
    const fixture = useFixture()
    const { engine, asked } = withJobs(fixture)
    await ok(engine.run(computePredictions({ person: 'bruno' })))
    const before = await all(engine, { sort: 'predicted', person: 'bruno' })
    const rated = before.find((f) => f.predicted != null)!

    await ok(
      engine.run(
        personRate({
          person: 'bruno',
          ratings: [{ film: rated.id, rating: 8 }],
        }),
      ),
    )
    const after = await ok(
      engine.run(browseCatalog({ sort: 'predicted', person: 'bruno' })),
    )

    expect(asked).toEqual(['bruno'])
    expect(after.predicted).toEqual({ computing: false })
    // A Nota of hers is no prediction: the film she just rated is out.
    expect(after.films.some((f) => f.id === rated.id)).toBe(false)
    expect(after.films[0]?.predicted).not.toBeNull()
  })

  test('with no one to hand the job to, the engine computes it in the call', async () => {
    const fixture = useFixture()

    const page = await fixture.ok(
      browseCatalog({ sort: 'predicted', person: 'bruno' }),
      tasteWeights(fixture, 3, 5),
    )

    expect(page.predicted).toEqual({ computing: false })
    expect(page.films[0]?.predicted).not.toBeNull()
  })
})

describe('the Lançamentos and the Aposta shelf', () => {
  test('read a fresh set, and ask for no run', async () => {
    const fixture = useFixture()
    const { engine, asked } = withJobs(fixture)
    await ok(engine.run(computePredictions({ person: 'bruno' })))

    const out = await ok(
      engine.run(releases({ viewer: 'bruno', sort: 'predicted' })),
    )
    const shelf = await ok(engine.run(shelves({ person: 'bruno' })))

    expect(asked).toEqual([])
    // The order of releases.test.ts: Pequenos Milagres, Deserto Branco,
    // then Ventania, outside the Catálogo.
    expect(out.items.map((item) => item.tmdbId)).toEqual([64001, 64004, 64002])
    expect(out.items[0]?.predicted).toBeGreaterThan(8)
    // The Aposta of shelves.test.ts: Pequenos Milagres.
    expect(
      shelf.shelves.find((s) => s.key === 'bet')?.films.map((f) => f.id),
    ).toEqual(['tt9000601'])
  })

  test('a stale set asks for a new run, and they compute as before', async () => {
    const fixture = useFixture()
    const { engine, asked } = withJobs(fixture)
    await ok(engine.run(computePredictions({ person: 'bruno' })))
    await ok(
      engine.run(
        personRate({
          person: 'bruno',
          ratings: [{ film: 'tt9000101', rating: 6 }],
        }),
      ),
    )

    const out = await ok(
      engine.run(releases({ viewer: 'bruno', sort: 'predicted' })),
    )

    expect(asked).toEqual(['bruno'])
    expect(out.items[0]?.tmdbId).toBe(64001)
    expect(out.items[0]?.predicted).toBeGreaterThan(8)
  })

  test('with no set, they compute as before and ask for nothing', async () => {
    const fixture = useFixture()
    const { engine, asked } = withJobs(fixture)

    await ok(engine.run(releases({ viewer: 'bruno', sort: 'predicted' })))
    await ok(engine.run(shelves({ person: 'bruno' })))

    expect(asked).toEqual([])
  })
})
