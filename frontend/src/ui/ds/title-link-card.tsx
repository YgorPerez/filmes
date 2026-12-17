import type { ClassIndRating } from '@filmes/engine'
import { ARCHIVO, CONDENSED, fitText, fontOf, wrapText } from './card-text'
import { CardLine, CardPoster, LinkCard } from './link-card'

// The link preview of a film's and a series' page (#1995, map #1993): the poster on the left; on the right the
// Brazilian title, the original one smaller, the year and the runtime (a series' years and seasons) after the
// ClassInd seal, the IMDb's rating and who directed it, over the Finder brand. Only the Catálogo: what a visitor
// reads on the open page (#1175), never a Pessoa's Nota or reasons (ADR 0015). The server draws it as a JPEG
// (`/cartao/filme/<id>.jpg`, `/cartao/serie/<id>.jpg`).

/** What the card shows, as plain data: its hash is the image's `v`. */
export interface TitleCardShows {
  /** Bumped when the drawing changes and the data does not. */
  readonly revision: number
  readonly title: string
  readonly originalTitle: string | null
  /** "2016", "1h56"; a series' "2015–2022", "3 temporadas". */
  readonly facts: readonly string[]
  readonly ageRating: ClassIndRating | null
  /** "7,4 IMDb", or null without a rating. */
  readonly imdb: string | null
  /** "Direção de Denis Villeneuve", or null. */
  readonly credit: string | null
  /** TMDB's poster, or null: the spine with the initial. */
  readonly poster: string | null
  /** What the screen reader hears: the title and the description. */
  readonly label: string
}

/** The poster's box, 2:3, clear of the brand at the bottom. */
const POSTER = { x: 64, y: 52, width: 304, height: 456 }
/** The column right of the poster. */
const LEFT = 424
const WIDTH = 1200 - LEFT - 64

const TITLE_SIZE = 76
const TITLE_LEADING = 80

/** The seal's square: the age on an outlined square, in the room's own
 * colours (the ClassInd's official ones are the old theme's tokens, which
 * the server does not read). */
const SEAL = 48

function Seal({
  rating,
  x,
  y,
}: {
  rating: ClassIndRating
  x: number
  y: number
}) {
  return (
    <g>
      <rect
        x={x + 1.5}
        y={y + 1.5}
        width={SEAL - 3}
        height={SEAL - 3}
        rx={6}
        fill="var(--color-raised)"
        stroke="var(--color-fg-2)"
        strokeWidth={3}
      />
      <text
        x={x + SEAL / 2}
        y={y + SEAL / 2 + 11}
        textAnchor="middle"
        {...fontOf(CONDENSED)}
        fontWeight={800}
        fontSize={30}
        fill="var(--color-fg)"
      >
        {rating}
      </text>
    </g>
  )
}

export function TitleLinkCard({
  title,
  originalTitle,
  facts,
  ageRating,
  imdb,
  credit,
  poster,
  label,
}: Omit<TitleCardShows, 'revision'>) {
  const titleLines = wrapText(title, WIDTH, TITLE_SIZE, 2, CONDENSED)
  let y = 132
  const titleTop = y
  y += (titleLines.length - 1) * TITLE_LEADING
  const original =
    originalTitle === null ? null : fitText(originalTitle, WIDTH, 34, ARCHIVO)
  const originalY = y + 56
  if (original !== null) y = originalY
  const factsY = y + 80
  const factsText = facts.join(' · ')
  const factsX = ageRating === null ? LEFT : LEFT + SEAL + 20
  const imdbY = factsY + 72
  const creditY = (imdb === null ? factsY : imdbY) + 64
  return (
    <LinkCard label={label}>
      <CardPoster title={title} poster={poster} {...POSTER} />
      <text
        {...fontOf(CONDENSED)}
        fontWeight={800}
        fontSize={TITLE_SIZE}
        letterSpacing={-0.01 * TITLE_SIZE}
        fill="var(--color-fg)"
      >
        {titleLines.map((line, i) => (
          <tspan key={line} x={LEFT} y={titleTop + i * TITLE_LEADING}>
            {line}
          </tspan>
        ))}
      </text>
      {original !== null && (
        <CardLine
          x={LEFT}
          y={originalY}
          role="body"
          size={34}
          fill="var(--color-fg-2)"
        >
          {original}
        </CardLine>
      )}
      {ageRating !== null && (
        <Seal rating={ageRating} x={LEFT} y={factsY - SEAL / 2 - 12} />
      )}
      {factsText !== '' && (
        <CardLine x={factsX} y={factsY} role="body" size={36}>
          {fitText(factsText, LEFT + WIDTH - factsX, 36, ARCHIVO)}
        </CardLine>
      )}
      {imdb !== null && (
        <CardLine x={LEFT} y={imdbY} role="display" size={48}>
          {imdb}
        </CardLine>
      )}
      {credit !== null && (
        <CardLine
          x={LEFT}
          y={creditY}
          role="body"
          size={34}
          fill="var(--color-fg-2)"
        >
          {fitText(credit, WIDTH, 34, ARCHIVO)}
        </CardLine>
      )}
    </LinkCard>
  )
}
