import { CONDENSED, wrapText } from './card-text'
import { CardLine, LinkCard } from './link-card'
import type { CardFilm } from './profile-link-card'
import { mosaicFilms, placesOf, WALL_LEFT, type Place } from './mosaic-layout'

// The link preview of a page of posters (#2064, map #2059): its title and a line under it on the left, and the first
// posters the page shows on the right, in its order, row by row: a wall of twelve, the columns a little out of step,
// or for a short list the biggest even grid it fills (`mosaic-layout.ts`). Explorar draws it with its filters
// ("Terror"); Lançamentos, with "Nos cinemas agora" (#2065). Only what a visitor reads on the page (ADR 0015): the
// server draws it from the visitor's read.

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
  const drawn = mosaicFilms(films)
  const places = placesOf(drawn.length)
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
        {places.map((place, i) => {
          const film = drawn[i]
          return (
            film && <MosaicPoster key={film.id} film={film} place={place} />
          )
        })}
      </g>
      <MosaicWords title={title} subtitle={subtitle} />
    </LinkCard>
  )
}

/** The title, in three lines at most, and the line under it. */
function MosaicWords({ title, subtitle }: { title: string; subtitle: string }) {
  const titleLines = wrapText(title, TEXT_WIDTH, TITLE_SIZE, 3, CONDENSED)
  const subtitleTop =
    TITLE_TOP + (titleLines.length - 1) * TITLE_LEADING + SUBTITLE_LEADING + 24
  return (
    <>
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
    </>
  )
}
