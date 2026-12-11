import type { ListOptions } from '#/content/list-filter-params'
import type { SeedLoaders } from '#/content/seed-grid'
import type { GridTile } from '#/platform/seed-grid'
import farol from './fixture-posters/tt9000101.svg?url'
import milagres from './fixture-posters/tt9000601.svg?url'
import estreia from './fixture-posters/tt9000701.svg?url'
import ponte from './fixture-posters/tt9000801.svg?url'
import { GALLERY_OPTIONS } from './gallery.fixture'

// The Grade de sementes (#499) for the tests and the stories: a few tiles
// with the fixture's covers, the rest with the title on the cover, and the
// server's calls answered from them: the grid without its covers, which
// come apart, as on the server (#1507).

const plain = (n: number): GridTile => ({
  id: `tt90050${String(n).padStart(2, '0')}`,
  title: `Filme ${n}`,
  year: 2000 + n,
  poster: null,
  newToThem: n % 2 === 0,
})

export const GRID_TILES: readonly GridTile[] = [
  {
    id: 'tt9000101',
    title: 'O Farol de Areia',
    year: 2012,
    poster: farol,
    newToThem: false,
  },
  {
    id: 'tt9000102',
    title: 'Maré Baixa',
    year: 2015,
    poster: null,
    newToThem: true,
  },
  {
    id: 'tt9000601',
    title: 'Pequenos Milagres',
    year: 2016,
    poster: milagres,
    newToThem: false,
  },
  {
    id: 'tt9000701',
    title: 'Deserto Branco',
    year: 2019,
    poster: estreia,
    newToThem: true,
  },
  {
    id: 'tt9000801',
    title: 'A Ponte',
    year: 2003,
    poster: ponte,
    newToThem: true,
  },
  ...Array.from({ length: 7 }, (_, i) => plain(i + 1)),
]

/** The 3 tiles a pick opens: "Aberto 1" to 3 after the picked one. */
const opened = (filmId: string): GridTile[] =>
  [1, 2, 3].map((n) => ({
    id: `tt9006${filmId.slice(-3)}${n}`,
    title: `Aberto ${n} de ${filmId}`,
    year: 2010 + n,
    poster: null,
    newToThem: true,
  }))

/** The fixture's Séries de TV (#531), as a grid of shows. */
const SHOW_TILES: readonly GridTile[] = [
  ['tt9050701', 'Vila Serena', 2019],
  ['tt9050702', 'O Vale Calado', 2023],
  ['tt9050703', 'Estação Norte', 2015],
].map(([id, title, year]) => ({
  id: id as string,
  title: title as string,
  year: year as number,
  poster: null,
  newToThem: true,
}))

/** The form's list options, for the filter row over the grid (#1582). */
export const SEED_LISTS: ListOptions = { ...GALLERY_OPTIONS, moods: [] }

/** The server's calls, answered from the fixture tiles: the shows' when
 * the grid asks for them, and Já vi or Não vi by `newToThem` (#1582). */
export const fixtureLoaders = (): SeedLoaders => ({
  grid: async ({ kind, filters }) => ({
    tiles: (kind === 'show' ? SHOW_TILES : GRID_TILES)
      .filter(
        (tile) =>
          filters?.seen === undefined ||
          tile.newToThem === (filters.seen === 'unseen'),
      )
      .map((tile) => ({ ...tile, poster: null })),
    maxPicks: 5,
  }),
  covers: async ({ films }) =>
    Object.fromEntries(
      films.map((id) => [
        id,
        GRID_TILES.find((tile) => tile.id === id)?.poster ?? null,
      ]),
    ),
  expand: async ({ filmId }) => ({ tiles: opened(filmId) }),
})
