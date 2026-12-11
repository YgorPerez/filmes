// Grade de sementes [seedGrid] (#498, map #455): the tiles of "filmes como
// o de hoje", from the Presentes' highest Notas and watchlist, each followed
// by its most similar film no Presente has seen; the most-voted Candidatos
// when there is no Nota; and `expandSeed`, the 3 similar films a picked
// tile opens.

import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vite-plus/test'
import {
  expandSeed,
  importLetterboxd,
  personRate,
  personRatingsOf,
  personVeto,
  seedGrid,
} from '../../src/index.ts'
import { zipOf } from '../imports/zip.ts'
import { useFixture } from '../fixture.ts'

// Bruno's Notas of 5 (`LEIAME.md`): O Farol de Areia (2025) and Fronteira
// (2019). Every film he gave a Nota to is one he has seen.
const BRUNO_SEEN = [
  'tt9000101',
  'tt9000102',
  'tt9000103',
  'tt9000201',
  'tt9000202',
  'tt9000301',
  'tt9000303',
  'tt9000401',
  'tt9000402',
  'tt9000501',
  'tt9000503',
]

describe('seedGrid', () => {
  test("starts from a Presente's top Notas, each followed by an unseen similar film", async () => {
    const fixture = useFixture()
    const grid = await fixture.ok(seedGrid({ attendees: ['bruno'] }))
    const [first, second, third, fourth] = grid.tiles
    expect(first).toMatchObject({
      id: 'tt9000101',
      origin: 'rating',
      newToThem: false,
    })
    expect(second).toMatchObject({
      origin: 'similar',
      seedOf: 'tt9000101',
      newToThem: true,
    })
    expect(third).toMatchObject({ id: 'tt9000401', origin: 'rating' })
    expect(fourth).toMatchObject({
      origin: 'similar',
      seedOf: 'tt9000401',
      newToThem: true,
    })
    expect(BRUNO_SEEN).not.toContain(second?.id)
    expect(grid.tiles.length).toBeLessThanOrEqual(24)
    expect(new Set(grid.tiles.map((t) => t.id)).size).toBe(grid.tiles.length)
  })

  test('never shows a film a Presente vetoed', async () => {
    const fixture = useFixture()
    const both = { attendees: ['bruno', 'iara'] }
    const before = await fixture.ok(seedGrid(both))
    const similar = before.tiles.find((t) => t.origin === 'similar')
    if (similar === undefined) throw new Error('no similar tile')
    await fixture.ok(
      personVeto({ person: 'iara', text: 'nunca', target: similar.id }),
    )
    const after = await fixture.ok(seedGrid(both))
    expect(after.tiles.map((t) => t.id)).not.toContain(similar.id)
  })

  test('a Presente without Notas gets the most-voted Candidatos', async () => {
    const fixture = useFixture()
    const grid = await fixture.ok(seedGrid({ attendees: ['teo'] }))
    expect(grid.tiles).toHaveLength(24)
    expect(new Set(grid.tiles.map((t) => t.origin))).toEqual(
      new Set(['popular']),
    )
    // The fixture's most-voted Candidatos: Pequenos Milagres (80,000 votes)
    // and Deserto Branco (70,000).
    expect(grid.tiles.slice(0, 2).map((t) => t.id)).toEqual([
      'tt9000601',
      'tt9000701',
    ])
    expect(grid.tiles.every((t) => t.newToThem)).toBe(true)
  })

  test('a watchlist film is a seed too', async () => {
    const fixture = useFixture()
    const watchlist =
      'Date,Name,Year,Letterboxd URI\n2024-10-01,Jardim Suspenso,2017,https://boxd.it/9b1\n'
    await fixture.ok(
      importLetterboxd({
        person: 'teo',
        original: 'letterboxd-teo.zip',
        content: zipOf([['watchlist.csv', watchlist]]),
        author: { name: 'Dono', email: 'dono@example.org' },
      }),
    )
    const grid = await fixture.ok(seedGrid({ attendees: ['teo'] }))
    expect(grid.tiles[0]).toMatchObject({
      id: 'tt9000301',
      origin: 'watchlist',
      newToThem: true,
    })
    expect(grid.tiles[1]).toMatchObject({
      origin: 'similar',
      seedOf: 'tt9000301',
    })
  })

  test('the picked tiles lead the grid, at most 5', async () => {
    const fixture = useFixture()
    const grid = await fixture.ok(
      seedGrid({ attendees: ['teo'], picked: ['tt9000601'] }),
    )
    expect(grid.tiles[0]).toMatchObject({ id: 'tt9000601', origin: 'picked' })
    expect(grid.maxPicks).toBe(5)
    const six = ['601', '602', '603', '701', '702', '703'].map(
      (n) => `tt9000${n}`,
    )
    const outcome = await fixture.run(
      seedGrid({ attendees: ['teo'], picked: six }),
    )
    expect(outcome.output).toMatchObject({ error: { code: 'invalid_usage' } })
  })
})

/** The fixture's films of an IMDb genre, from its `generos_imdb.csv`. */
const filmsOfGenre = (genre: string) =>
  new Set(
    readFileSync(
      new URL(
        '../../../../tests/fixture/catalogo/generos_imdb.csv',
        import.meta.url,
      ),
      'utf8',
    )
      .split('\n')
      .map((line) => line.split(','))
      .filter((cells) => cells[2] === genre)
      .map((cells) => cells[0]),
  )

describe('seedGrid filters (#1582)', () => {
  test('seen keeps only films a Presente has seen, and measures nothing new', async () => {
    const fixture = useFixture()
    const grid = await fixture.ok(
      seedGrid({ attendees: ['bruno', 'teo'], filters: { seen: 'seen' } }),
    )
    expect(grid.tiles.length).toBeGreaterThan(0)
    for (const tile of grid.tiles) {
      expect(tile.newToThem).toBe(false)
      expect(BRUNO_SEEN).toContain(tile.id)
    }
    expect(grid.tiles.some((t) => t.origin === 'similar')).toBe(false)
  })

  test('unseen keeps only films no Presente has seen', async () => {
    const fixture = useFixture()
    const grid = await fixture.ok(
      seedGrid({ attendees: ['bruno'], filters: { seen: 'unseen' } }),
    )
    expect(grid.tiles.length).toBeGreaterThan(0)
    for (const tile of grid.tiles) {
      expect(tile.newToThem).toBe(true)
      expect(BRUNO_SEEN).not.toContain(tile.id)
    }
  })

  test('a genre and a decade narrow the grid, together', async () => {
    const fixture = useFixture()
    const drama = filmsOfGenre('Drama')
    const all = await fixture.ok(seedGrid({ attendees: ['teo'] }))
    const dramas = await fixture.ok(
      seedGrid({ attendees: ['teo'], filters: { genres: ['Drama'] } }),
    )
    expect(dramas.tiles.length).toBeGreaterThan(0)
    expect(dramas.tiles.length).toBeLessThan(all.tiles.length)
    for (const tile of dramas.tiles) expect(drama).toContain(tile.id)

    const decade = dramas.tiles[0]?.year
    if (decade === undefined || decade === null) throw new Error('no year')
    const from = decade - (decade % 10)
    const narrow = await fixture.ok(
      seedGrid({
        attendees: ['teo'],
        filters: { genres: ['Drama'], decades: [from] },
      }),
    )
    expect(narrow.tiles.length).toBeGreaterThan(0)
    for (const tile of narrow.tiles) {
      expect(drama).toContain(tile.id)
      expect(tile.year).toBeGreaterThanOrEqual(from)
      expect(tile.year).toBeLessThan(from + 10)
    }
  })

  test('a picked tile leads the grid even when a filter leaves it out', async () => {
    const fixture = useFixture()
    const grid = await fixture.ok(
      seedGrid({
        attendees: ['bruno'],
        picked: ['tt9000101'],
        filters: { seen: 'unseen' },
      }),
    )
    expect(grid.tiles[0]).toMatchObject({ id: 'tt9000101', origin: 'picked' })
    expect(grid.tiles.slice(1).map((t) => t.id)).not.toContain('tt9000101')
  })
})

// The fixture's Séries de TV (#507): Vila Serena (52,000 votes), O Vale
// Calado (18,000) and Estação Norte (9,000).
const SHOWS = ['tt9050701', 'tt9050702', 'tt9050703']

describe('seedGrid of Séries de TV (#531)', () => {
  test('with kind show, the tiles are Séries de TV only, the most voted first', async () => {
    const fixture = useFixture()
    const grid = await fixture.ok(
      seedGrid({ attendees: ['teo'], kind: 'show' }),
    )
    expect(grid.tiles.map((t) => t.id)).toEqual(SHOWS)
    expect(new Set(grid.tiles.map((t) => t.origin))).toEqual(
      new Set(['popular']),
    )
  })

  test('a Nota of a show seeds the grid of shows, never the one of films', async () => {
    const fixture = useFixture()
    await fixture.ok(
      personRate({
        person: 'teo',
        ratings: [{ film: 'tt9050703', rating: 10 }],
        author: { name: 'Dono', email: 'dono@example.org' },
      }),
    )
    expect(
      await fixture.ok(
        personRatingsOf({ person: 'teo', films: ['tt9050703'] }),
      ),
    ).toEqual({ tt9050703: 10 })

    const shows = await fixture.ok(
      seedGrid({ attendees: ['teo'], kind: 'show' }),
    )
    expect(shows.tiles[0]).toMatchObject({
      id: 'tt9050703',
      origin: 'rating',
      newToThem: false,
    })
    const films = await fixture.ok(seedGrid({ attendees: ['teo'] }))
    expect(films.tiles.map((t) => t.id)).not.toContain('tt9050703')
  })

  test('expandSeed of a show opens only shows', async () => {
    const fixture = useFixture()
    const opened = await fixture.ok(
      expandSeed({
        attendees: ['teo'],
        filmId: 'tt9050701',
        shown: ['tt9050701'],
        kind: 'show',
      }),
    )
    for (const tile of opened) expect(SHOWS).toContain(tile.id)
    const fromFilms = await fixture.ok(
      expandSeed({ attendees: ['teo'], filmId: 'tt9050701', shown: [] }),
    )
    for (const tile of fromFilms) expect(SHOWS).not.toContain(tile.id)
  })
})

describe('expandSeed', () => {
  test('opens 3 similar films the grid does not show', async () => {
    const fixture = useFixture()
    const grid = await fixture.ok(seedGrid({ attendees: ['bruno'] }))
    const shown = grid.tiles.map((t) => t.id)
    const opened = await fixture.ok(
      expandSeed({ attendees: ['bruno'], filmId: 'tt9000101', shown }),
    )
    expect(opened).toHaveLength(3)
    for (const tile of opened) {
      expect(shown).not.toContain(tile.id)
      expect(tile).toMatchObject({ origin: 'similar', seedOf: 'tt9000101' })
    }
  })

  test('opens 3 similar films after a tile of the Já vi grid (#1582)', async () => {
    const fixture = useFixture()
    const grid = await fixture.ok(
      seedGrid({ attendees: ['bruno'], filters: { seen: 'seen' } }),
    )
    const shown = grid.tiles.map((t) => t.id)
    expect(shown).toContain('tt9000101')
    const opened = await fixture.ok(
      expandSeed({ attendees: ['bruno'], filmId: 'tt9000101', shown }),
    )
    expect(opened).toHaveLength(3)
    for (const tile of opened) expect(shown).not.toContain(tile.id)
  })
})
