import { CONDENSED, wrapText } from './card-text'
import { CardLine, LinkCard } from './link-card'
import type { CardFilm } from './profile-link-card'

// The link preview of a page of posters (#2064, map #2059): its title and a line under it on the left, and the first
// posters the page shows on the right, in its order, row by row: a wall of twelve, the columns a little out of step,
// or for a short list the biggest even grid it fills (six, four, three, two or one), centred. Explorar
// draws it with its filters ("Terror"); Lançamentos, with "Nos cinemas agora" (#2065). Only what a visitor reads on
// the page (ADR 0015): the server draws it from the visitor's read.

/** What the card shows, as plain data: its hash is the image's `v`. */
export interface MosaicCardShows {
  /** Bumped when the drawing changes and the data does not. */
  readonly revision: number
  /** "Explorar o Catálogo", "Terror", "Nos cinemas agora". */
  readonly title: string
  /** The line under it: "312 filmes, dos mais votados". */
  readonly subtitle: string
  /** The films the card draws, in the page's order (`mosaicFilms`). */
  readonly films: readonly CardFilm[]
  /** What the screen reader hears: the title and the description. */
  readonly label: string
}

/** The full wall: four columns of three posters, 148×222, the columns a
 * little out of step and cut by the card's edges. */
const COLUMNS = 4
const ROWS = 3
const WIDTH = 148
const HEIGHT = 222
const GAP = 14
const WALL_LEFT = 574
/** Each column's first poster, a little above or at the card's top. */
const COLUMN_TOP = [-28, 12, -52, -8] as const

/** How many posters the card shows. */
export const MOSAIC_POSTERS = COLUMNS * ROWS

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

type Place = { x: number; y: number; width: number; height: number }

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
const placesOf = (count: number): Place[] =>
  count >= MOSAIC_POSTERS
    ? Array.from({ length: MOSAIC_POSTERS }, (_, i) => wallPlace(i))
    : gridPlaces(count)

/** The words, on the left of the posters. */
const LEFT = 64
const TEXT_WIDTH = WALL_LEFT - LEFT - 40
const TITLE_SIZE = 76
const TITLE_LEADING = 76
const TITLE_TOP = 150
const SUBTITLE_SIZE = 30
const SUBTITLE_LEADING = 40

/** A film on the card: its title on a velvet-edged card, under its poster
 * (a film with none, or whose poster did not come, shows the title). */
function MosaicPoster({
  film,
  place: { x, y, width, height },
}: {
  film: CardFilm
  place: Place
}) {
  const size = Math.max(22, Math.round(width / 6.5))
  const lines = wrapText(film.title, width - 28, size, 4, CONDENSED)
  return (
    <g>
      <rect
        x={x}
        y={y}
        width={width}
        height={height}
        rx={6}
        fill="var(--color-sunken)"
        stroke="var(--color-line)"
        strokeWidth={2}
      />
      <rect x={x} y={y} width={width} height={8} fill="var(--color-brand)" />
      {lines.map((line, i) => (
        <CardLine
          key={line}
          x={x + 14}
          y={y + 24 + size * (i + 1) * 1.05}
          role="display"
          size={size}
          fill="var(--color-fg-2)"
        >
          {line}
        </CardLine>
      ))}
      {film.poster !== null && (
        <image
          href={film.poster}
          x={x}
          y={y}
          width={width}
          height={height}
          preserveAspectRatio="xMidYMid slice"
        />
      )}
    </g>
  )
}

export function MosaicLinkCard({
  title,
  subtitle,
  films,
  label,
}: Omit<MosaicCardShows, 'revision'>) {
  const titleLines = wrapText(title, TEXT_WIDTH, TITLE_SIZE, 3, CONDENSED)
  const drawn = mosaicFilms(films)
  const places = placesOf(drawn.length)
  const subtitleTop =
    TITLE_TOP + (titleLines.length - 1) * TITLE_LEADING + SUBTITLE_LEADING + 24
  return (
    <LinkCard label={label}>
      <defs>
        <clipPath id="mosaic-wall">
          {/* Under the velvet edge on top, to the card's right edge. */}
          <rect
            x={WALL_LEFT - 4}
            y={12}
            width={1204 - WALL_LEFT}
            height={618}
          />
        </clipPath>
      </defs>
      <g clipPath="url(#mosaic-wall)">
        {drawn.map((film, i) => (
          <MosaicPoster
            key={film.id}
            film={film}
            place={places[i] ?? wallPlace(i)}
          />
        ))}
      </g>
      {titleLines.map((line, i) => (
        <CardLine
          key={line}
          x={LEFT}
          y={TITLE_TOP + i * TITLE_LEADING}
          role="display"
          size={TITLE_SIZE}
        >
          {line}
        </CardLine>
      ))}
      {wrapText(subtitle, TEXT_WIDTH, SUBTITLE_SIZE, 2).map((line, i) => (
        <CardLine
          key={line}
          x={LEFT}
          y={subtitleTop + i * SUBTITLE_LEADING}
          role="body"
          size={SUBTITLE_SIZE}
          fill="var(--color-fg-2)"
        >
          {line}
        </CardLine>
      ))}
    </LinkCard>
  )
}
