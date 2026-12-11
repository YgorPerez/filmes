// The Grade de sementes for Nova Sessão (#499, map #455) on the real
// engine fixture: the tiles with their covers, and the 3 a picked tile
// opens.
import { makeEngine } from '@filmes/engine'
import { describe, expect, it } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import {
  seedCoversParams,
  seedExpansionParams,
  seedGridParams,
} from '#/content/seed-grid'
import { seedCovers, seedExpansion, seedTiles } from './seed-grid'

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
  it('gives the Presentes’ tiles with title and year, the covers apart (#1507)', async () => {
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

  it('passes the filters to the engine: Já vi keeps the films they have seen (#1582)', async () => {
    const fixture = useFixture()
    await withEngine(fixture.vars, async (run) => {
      const answer = await seedTiles(run, {
        attendees: ['bruno'],
        filters: { seen: 'seen' },
      })
      if (!('tiles' in answer)) throw new Error('refused')
      expect(answer.tiles.length).toBeGreaterThan(0)
      expect(answer.tiles.every((tile) => !tile.newToThem)).toBe(true)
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

describe('seedCovers', () => {
  it('gives each film its cover, null without one', async () => {
    const fixture = useFixture()
    await withEngine(fixture.vars, async (run) => {
      expect(await seedCovers(run, ['tt9000101', 'tt9000102'])).toEqual({
        tt9000101: null,
        tt9000102: null,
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
  it('takes the filters, leaving out what is off (#1582)', () => {
    expect(
      seedGridParams({
        attendees: ['bruno'],
        filters: { seen: 'seen', genres: ['Drama'], decades: [1990] },
      }),
    ).toEqual({
      attendees: ['bruno'],
      picked: [],
      filters: { seen: 'seen', genres: ['Drama'], decades: [1990] },
    })
    expect(
      seedGridParams({ attendees: ['bruno'], filters: { genres: [] } }),
    ).toEqual({ attendees: ['bruno'], picked: [] })
    expect(() =>
      seedGridParams({ attendees: ['bruno'], filters: { seen: 'maybe' } }),
    ).toThrow('bad seen')
    expect(() =>
      seedGridParams({ attendees: ['bruno'], filters: { decades: [1995] } }),
    ).toThrow('bad decades')
    expect(() =>
      seedGridParams({ attendees: ['bruno'], filters: { genres: ['<x>'] } }),
    ).toThrow('bad list')
  })
})

describe('the server functions’ input, second part', () => {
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
    expect(seedCoversParams({ films: ['tt9000101'] })).toEqual({
      films: ['tt9000101'],
    })
    const many = Array.from({ length: 25 }, (_, i) => `tt10000${i + 10}`)
    expect(() => seedCoversParams({ films: many })).toThrow('bad list')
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
