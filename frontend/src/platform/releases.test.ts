// The Lançamentos page's data (#641): the engine's `releases` for the
// logged-in Dono, with Today, so the page splits Nos cinemas from Chegando.
import { makeEngine } from '@filmes/engine'
import { expect, test } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture'
import { tasteWeights } from '../../../packages/engine/test/recommendation/support'
import { RECORDED } from '../../../packages/engine/test/sources/support'
import { releasesPage } from './releases'

const withEngine =
  (
    body: (engine: ReturnType<typeof makeEngine>) => Promise<void>,
    taste = false,
  ) =>
  async () => {
    const fixture = useFixture()
    const engine = makeEngine({
      ...fixture.vars,
      ...RECORDED,
      ...(taste ? tasteWeights(fixture, 3, 5) : {}),
    })
    try {
      await body(engine)
    } finally {
      await engine.dispose()
    }
  }

test(
  'the page gets Today and the window’s releases, by date',
  withEngine(async (engine) => {
    const page = await releasesPage(engine, 'bruno', 'date')

    expect(page?.today).toBe('2026-11-20')
    expect(page?.warnings).toEqual([])
    expect(page?.items.map((item) => [item.title, item.filmId])).toEqual([
      ['Pequenos Milagres', 'tt9000601'],
      ['Ventania', null],
      ['Deserto Branco', 'tt9000701'],
    ])
  }),
)

test(
  'by Nota prevista, highest first and the film with none last',
  withEngine(async (engine) => {
    const page = await releasesPage(engine, 'bruno', 'predicted')

    // Pequenos Milagres is well above Deserto Branco for him (#640's test).
    expect(page?.items.map((item) => item.title)).toEqual([
      'Pequenos Milagres',
      'Deserto Branco',
      'Ventania',
    ])
    expect(page?.items[0]?.predicted).toBeGreaterThan(8)
  }, true),
)

test(
  'a viewer the engine does not know gets nothing',
  withEngine(async (engine) => {
    expect(await releasesPage(engine, 'ninguem', 'date')).toBeNull()
  }),
)
