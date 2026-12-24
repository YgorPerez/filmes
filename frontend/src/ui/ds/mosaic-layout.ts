import type { CardFilm } from './profile-link-card'

// Where the mosaic card's posters go (#2064, map #2059): the full wall of twelve for a long list, or for a short one
// the biggest even grid it fills, centred on the right side; and which films it draws. Plain data, so the server's
// preview (`platform/mosaic-card.ts`) and the card (`mosaic-link-card.tsx`) agree.

/** The full wall: four columns of three posters, 148×222, the columns a
 * little out of step and cut by the card's edges. */
const COLUMNS = 4
const ROWS = 3
const WIDTH = 148
const HEIGHT = 222
const GAP = 14
export const WALL_LEFT = 574
/** Each column's first poster, a little above or at the card's top. */
const COLUMN_TOP = [-28, 12, -52, -8] as const

/** How many posters the card shows. */
const MOSAIC_POSTERS = COLUMNS * ROWS

/** A short list's grids, by how many posters they hold, the biggest
 * first: a list of 7 shows 6, in three columns of two. */
const GRIDS = [
  { posters: 6, columns: 3, rows: 2 },
  { posters: 4, columns: 2, rows: 2 },
  { posters: 3, columns: 3, rows: 1 },
  { posters: 2, columns: 2, rows: 1 },
  { posters: 1, columns: 1, rows: 1 },
] as const

/** Where a short list's grid goes: the right side within the card's
 * margins, the grid centred in it. */
const AREA = { left: WALL_LEFT, right: 1136, top: 64, bottom: 566 }
const GRID_GAP = 18

/** How many posters a card of `films` draws: the full wall, or the
 * biggest grid it fills; none for none. */
const drawnOf = (films: number) =>
  films >= MOSAIC_POSTERS
    ? MOSAIC_POSTERS
    : (GRIDS.find((grid) => grid.posters <= films)?.posters ?? 0)

/** The films a card of `films` draws, in their order: those with a poster
 * when there are enough of them for the same grid, so a missing one is
 * skipped rather than drawn. */
export function mosaicFilms(films: readonly CardFilm[]): CardFilm[] {
  const drawn = drawnOf(films.length)
  const posters = films.filter((film) => film.poster !== null)
  return (posters.length >= drawn ? posters : films).slice(0, drawn)
}

export type Place = { x: number; y: number; width: number; height: number }

/** Where the poster `i` of the full wall goes, row by row. */
const wallPlace = (i: number): Place => ({
  x: WALL_LEFT + (i % COLUMNS) * (WIDTH + GAP),
  y: (COLUMN_TOP[i % COLUMNS] ?? 0) + Math.floor(i / COLUMNS) * (HEIGHT + GAP),
  width: WIDTH,
  height: HEIGHT,
})

/** The places of a short list's grid of `count` posters: as big as the
 * area lets them be, at 2:3, the grid centred. */
function gridPlaces(count: number): Place[] {
  const grid = GRIDS.find((g) => g.posters === count) ?? GRIDS[4]
  const width = AREA.right - AREA.left
  const height = AREA.bottom - AREA.top
  const h = Math.min(
    (height - (grid.rows - 1) * GRID_GAP) / grid.rows,
    ((width - (grid.columns - 1) * GRID_GAP) / grid.columns) * 1.5,
  )
  const w = h / 1.5
  const left =
    AREA.left + (width - grid.columns * w - (grid.columns - 1) * GRID_GAP) / 2
  const top =
    AREA.top + (height - grid.rows * h - (grid.rows - 1) * GRID_GAP) / 2
  return Array.from({ length: count }, (_, i) => ({
    x: Math.round(left + (i % grid.columns) * (w + GRID_GAP)),
    y: Math.round(top + Math.floor(i / grid.columns) * (h + GRID_GAP)),
    width: Math.round(w),
    height: Math.round(h),
  }))
}

/** The places of the films a card draws. */
export const placesOf = (count: number): Place[] =>
  count >= MOSAIC_POSTERS
    ? Array.from({ length: MOSAIC_POSTERS }, (_, i) => wallPlace(i))
    : gridPlaces(count)
