import { CONDENSED, wrapText } from './card-text'
import { CardLine, CardPoster, LinkCard } from './link-card'
import type { CardFilm } from './profile-link-card'

// The link preview of a page of posters (#2064, map #2059): its title and a line under it on the left, and a wall of
// the first posters the page shows on the right, in its order, row by row, the columns a little out of step. Explorar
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
  /** The page's first films, in its order: `MOSAIC_POSTERS` at most. */
  readonly films: readonly CardFilm[]
  /** What the screen reader hears: the title and the description. */
  readonly label: string
}

/** The wall: four columns of three posters, 148×222. */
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

/** The words, on the left of the wall. */
const LEFT = 64
const TEXT_WIDTH = WALL_LEFT - LEFT - 40
const TITLE_SIZE = 76
const TITLE_LEADING = 76
const TITLE_TOP = 150
const SUBTITLE_SIZE = 30
const SUBTITLE_LEADING = 40

/** Where the poster `i` of the wall goes, row by row. */
const placeOf = (i: number) => ({
  x: WALL_LEFT + (i % COLUMNS) * (WIDTH + GAP),
  y: (COLUMN_TOP[i % COLUMNS] ?? 0) + Math.floor(i / COLUMNS) * (HEIGHT + GAP),
})

export function MosaicLinkCard({
  title,
  subtitle,
  films,
  label,
}: Omit<MosaicCardShows, 'revision'>) {
  const titleLines = wrapText(title, TEXT_WIDTH, TITLE_SIZE, 3, CONDENSED)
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
        {films.slice(0, MOSAIC_POSTERS).map((film, i) => (
          <CardPoster
            key={film.id}
            title={film.title}
            poster={film.poster}
            {...placeOf(i)}
            width={WIDTH}
            height={HEIGHT}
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
