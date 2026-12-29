import { useSyncExternalStore } from 'react'
import {
  POSTER_COLUMNS,
  postersOnly,
  posterSizeOf,
  type PosterRoom,
  type PosterSize,
} from '@filmes/finder/poster-size'
import type { GridColumns } from './ds/virtual-grid'
import { heldPlace, holdPlace } from './ds/grid-place'
import { openStorage } from './open-storage'
import { POSTER_SIZE_KEY } from './poster-size-script'

// Explorar's grids of posters in the size she chose (#2942, map #2937 D13
// and D14), kept on this device. The size lives on `<html>` (`data-posters`),
// put there before the first paint, and the columns are CSS (`poster-grid`
// of base.css): the page never lands in one grid and jumps to another. What
// the script needs of them (the rows of the virtual grid, the images'
// widths) comes from here.

/** From each width on, the room the grid has: base.css has the same ones. */
const ROOMS: ReadonlyArray<{ from: number; room: PosterRoom }> = [
  { from: 0, room: 'phone' },
  { from: 560, room: 'middle' },
  { from: 1040, room: 'wide' },
  { from: 1360, room: 'wider' },
  { from: 1680, room: 'widest' },
]

const roomAt = (width: number) =>
  ROOMS.findLast(({ from }) => width >= from)?.room ?? 'phone'

const listeners = new Set<() => void>()
const subscribe = (changed: () => void) => {
  listeners.add(changed)
  return () => {
    listeners.delete(changed)
  }
}

const root = () => document.documentElement

/** The size this device keeps; the default on the server. */
export function usePosterSize(): PosterSize {
  return useSyncExternalStore(
    subscribe,
    () => posterSizeOf(root().dataset.posters),
    () => posterSizeOf(undefined),
  )
}

/** Keeps a size on this device; every grid takes it at once, and the first
 * poster she saw stays where it was. */
export function choosePosterSize(size: PosterSize) {
  const place = heldPlace('.poster-grid')
  root().dataset.posters = size
  try {
    openStorage()?.setItem(POSTER_SIZE_KEY, size)
  } catch {
    // A full storage: the size holds for this page.
  }
  for (const changed of listeners) changed()
  if (place && !place.virtual) holdPlace(() => place.item, place.top)
}

const subscribeRoom = (changed: () => void) => {
  window.addEventListener('resize', changed)
  return () => window.removeEventListener('resize', changed)
}

/** The room at the window's width; the phone's on the server. */
export const usePosterRoom = () =>
  useSyncExternalStore(
    subscribeRoom,
    () => roomAt(window.innerWidth),
    (): PosterRoom => 'phone',
  )

const columnsOf = (size: PosterSize): GridColumns =>
  ROOMS.map(({ from, room }) => ({ from, count: POSTER_COLUMNS[room][size] }))
const COLUMNS: Record<PosterSize, GridColumns> = {
  large: columnsOf('large'),
  medium: columnsOf('medium'),
  small: columnsOf('small'),
}

/** The width of a poster in each size, for its `srcset`. */
const IMAGE_SIZES: Record<PosterSize, string> = {
  large:
    '(min-width: 1360px) 224px, (min-width: 1040px) 243px, (min-width: 560px) 30vw, 46vw',
  medium: '(min-width: 1040px) 192px, (min-width: 560px) 22vw, 30vw',
  small:
    '(min-width: 1360px) 166px, (min-width: 1040px) 158px, (min-width: 560px) 18vw, 22vw',
}
export const usePosterImage = () => IMAGE_SIZES[usePosterSize()]

/** A line's height before it is measured: the 2:3 poster in the page's
 * column, and the caption under it. */
function lineHeight(size: PosterSize) {
  const width = window.innerWidth
  const room = roomAt(width)
  const count = POSTER_COLUMNS[room][size]
  // `--container-wide` (tokens.css).
  const wide = Math.min(Math.max(1040, width * 0.84), 1440)
  const column = Math.min(width, width < 900 ? 720 : wide) - 32
  const poster = ((column - 12 * (count - 1)) / count) * 1.5
  // Match FinderCard at the default text size. On Back a different set of
  // rows may have been measured, so a pixel per estimate moves the grid.
  const caption = 6 + 16 * 1.25 + 2 + 12.5 * 1.3
  return Math.round(poster + (postersOnly(room, size) ? 0 : caption))
}

/** What the virtual grid needs of the size on. */
export function usePosterGrid() {
  const size = usePosterSize()
  return {
    columns: COLUMNS[size],
    estimateRow: () => lineHeight(size),
  }
}
