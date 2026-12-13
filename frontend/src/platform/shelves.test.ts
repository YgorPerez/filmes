// The home's Prateleiras (#654): the engine's `shelves` (#653) for the
// logged-in Dono, each film with its cover, and none for a Dono with fewer
// Notas than `[rating_percentile] min_ratings`. Every fixture Pessoa has
// fewer than the 20 of `config/weights.toml`; Bruno, with 11, gets past a
// minimum of 5.
import { makeEngine } from '@filmes/engine'
import { expect, test } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture'
import { weightsWith } from '../../../packages/engine/test/recommendation/support'
import { RECORDED } from '../../../packages/engine/test/sources/support'
import { homeShelves, shelfPageView } from './shelves'

const withEngine =
  (
    body: (engine: ReturnType<typeof makeEngine>) => Promise<void>,
    minRatings?: number,
  ) =>
  async () => {
    const fixture = useFixture()
    const engine = makeEngine({
      ...fixture.vars,
      ...RECORDED,
      ...(minRatings === undefined
        ? {}
        : weightsWith(
            fixture,
            'min_ratings = 20',
            `min_ratings = ${minRatings}`,
          )),
    })
    try {
      await body(engine)
    } finally {
      await engine.dispose()
    }
  }

test(
  'a Dono with enough Notas gets Para você first, each film with its cover',
  withEngine(async (engine) => {
    const out = await homeShelves(engine, 'bruno')

    expect(out.hidden).toBe(false)
    const forYou = out.shelves[0]
    expect(forYou?.title).toBe('Para você')
    expect(forYou?.films).toHaveLength(12)
    expect(forYou?.films[0]).toEqual({
      id: expect.stringMatching(/^tt/),
      title: expect.any(String),
      year: expect.any(Number),
      poster: expect.toBeOneOf([null, expect.any(String)]),
      predicted: expect.toBeOneOf([null, expect.any(Number)]),
      confidence: expect.toBeOneOf([null, expect.any(Number)]),
    })
  }, 5),
)

test(
  'a Dono below the minimum of Notas gets no shelves',
  withEngine(async (engine) => {
    expect(await homeShelves(engine, 'bruno')).toEqual({
      hidden: true,
      shelves: [],
    })
  }),
)

test(
  'a Dono the engine does not know gets no shelves',
  withEngine(async (engine) => {
    expect(await homeShelves(engine, 'ninguem')).toEqual({
      hidden: false,
      shelves: [],
    })
  }, 5),
)

test(
  "a shelf's page goes on from the home's row, and an unknown shelf is 'unknown'",
  withEngine(async (engine) => {
    const home = await homeShelves(engine, 'bruno')
    const forYou = home.shelves[0]!
    expect(forYou.slug).toBe('para-voce')
    expect(forYou.total).toBeGreaterThan(forYou.films.length)

    const next = await shelfPageView(engine, 'bruno', {
      slug: 'para-voce',
      cursor: forYou.films.length,
      size: 12,
    })
    if (next === null || next === 'unknown') throw new Error('no page')
    const shown = new Set(forYou.films.map((f) => f.id))
    expect(next.films.length).toBeGreaterThan(0)
    expect(next.films.filter((f) => shown.has(f.id))).toEqual([])
    expect(
      await shelfPageView(engine, 'bruno', {
        slug: 'nenhuma',
        cursor: 0,
        size: 12,
      }),
    ).toBe('unknown')
  }, 5),
)
