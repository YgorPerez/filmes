// The Grade de sementes for Nova Sessão (#499, map #455) on the real
// engine fixture: the tiles with their covers, and the 3 a picked tile
// opens.
import { makeEngine } from '@filmes/engine'
import { describe, expect, it } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { seedExpansionParams, seedGridParams } from '#/content/seed-grid'
import { seedExpansion, seedTiles } from './seed-grid'

const withEngine = async <A>(
  vars: Record<string, string | undefined>,
  task: (run: ReturnType<typeof makeEngine>['run']) => Promise<A>,
) => {
  const engine = makeEngine(vars)
  try {
    return await task(engine.run)
  } finally {
    await engine.dispose()
  }
}

describe('seedTiles', () => {
  it('gives the Presentes’ tiles with title, year and cover', async () => {
    const fixture = useFixture()
    await withEngine(fixture.vars, async (run) => {
      const answer = await seedTiles(run, { attendees: ['bruno'] })
      if (!('tiles' in answer)) throw new Error('refused')
      expect(answer.maxPicks).toBe(5)
      expect(answer.tiles[0]).toEqual({
        id: 'tt9000101',
        title: 'O Farol de Areia',
        year: 2012,
        poster: null,
        newToThem: false,
      })
      expect(answer.tiles[1]?.newToThem).toBe(true)
    })
  })

  it('leads with the picked tiles', async () => {
    const fixture = useFixture()
    await withEngine(fixture.vars, async (run) => {
      const answer = await seedTiles(run, {
        attendees: ['teo'],
        picked: ['tt9000701'],
      })
      if (!('tiles' in answer)) throw new Error('refused')
      expect(answer.tiles[0]?.id).toBe('tt9000701')
    })
  })

  it('gives Séries de TV with kind show (#531)', async () => {
    const fixture = useFixture()
    await withEngine(fixture.vars, async (run) => {
      const answer = await seedTiles(run, { attendees: ['teo'], kind: 'show' })
      if (!('tiles' in answer)) throw new Error('refused')
      expect(answer.tiles.map((t) => t.title)).toEqual([
        'Vila Serena',
        'O Vale Calado',
        'Estação Norte',
      ])
    })
  })

  it('refuses a Presente the engine does not know', async () => {
    const fixture = useFixture()
    await withEngine(fixture.vars, async (run) => {
      expect(await seedTiles(run, { attendees: ['ninguem'] })).toEqual({
        refused: true,
      })
    })
  })
})

describe('seedExpansion', () => {
  it('opens 3 films the grid does not show', async () => {
    const fixture = useFixture()
    await withEngine(fixture.vars, async (run) => {
      const grid = await seedTiles(run, { attendees: ['bruno'] })
      if (!('tiles' in grid)) throw new Error('refused')
      const shown = grid.tiles.map((t) => t.id)
      const opened = await seedExpansion(run, {
        attendees: ['bruno'],
        filmId: 'tt9000101',
        shown,
      })
      if (!('tiles' in opened)) throw new Error('refused')
      expect(opened.tiles).toHaveLength(3)
      for (const tile of opened.tiles) expect(shown).not.toContain(tile.id)
    })
  })
})

describe('the server functions’ input', () => {
  it('takes slugs and IMDb ids, at most 5 picks', () => {
    expect(seedGridParams({ attendees: ['bruno', 'iara'] })).toEqual({
      attendees: ['bruno', 'iara'],
      picked: [],
    })
    expect(
      seedGridParams({ attendees: ['bruno'], kind: 'show' }),
    ).toMatchObject({ kind: 'show' })
    expect(
      seedExpansionParams({
        attendees: ['bruno'],
        filmId: 'tt9050701',
        shown: [],
        kind: 'show',
      }),
    ).toMatchObject({ kind: 'show' })
    expect(() =>
      seedGridParams({ attendees: ['bruno'], kind: 'episode' }),
    ).toThrow('bad kind')
    expect(
      seedExpansionParams({
        attendees: ['bruno'],
        filmId: 'tt9000101',
        shown: ['tt9000102'],
      }),
    ).toEqual({
      attendees: ['bruno'],
      filmId: 'tt9000101',
      shown: ['tt9000102'],
    })
    const six = Array.from({ length: 6 }, (_, i) => `tt100000${i}`)
    expect(() => seedGridParams({ attendees: ['bruno'], picked: six })).toThrow(
      'bad list',
    )
    expect(() => seedGridParams({ attendees: ['../x'] })).toThrow('bad list')
    expect(() => seedGridParams(null)).toThrow('no data')
    expect(() =>
      seedExpansionParams({ attendees: ['bruno'], filmId: 'x', shown: [] }),
    ).toThrow('bad list')
  })
})
