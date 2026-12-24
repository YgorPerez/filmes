import { ARCHIVO, CONDENSED, fitText, fontOf, wrapText } from './card-text'
import { CardLine, CardPoster, CardStars, LinkCard } from './link-card'

// The link preview of one watch of a Pessoa's Histórico (#2000, map #1993), the old Diário entry: the film's poster on
// the left; on the right "Ana viu" ("reviu"), the film's title and year and her Nota when there is one, over the
// Finder brand. Never what she wrote about it (ADR 0015). What it draws is `ui/history-preview.ts`'s `shows`; the
// server draws it as a JPEG (`/cartao/historico.jpg`).

/** The poster's box, 2:3, clear of the brand at the bottom. */
const POSTER = { x: 64, y: 52, width: 304, height: 456 }
/** The column right of the poster. */
const LEFT = 424
const WIDTH = 1200 - LEFT - 64

const TITLE_SIZE = 76
const TITLE_LEADING = 80

/** The film's title, in two lines at most, from `top`. */
function TitleLines({ lines, top }: { lines: readonly string[]; top: number }) {
  return (
    <text
      {...fontOf(CONDENSED)}
      fontWeight={800}
      fontSize={TITLE_SIZE}
      letterSpacing={-0.01 * TITLE_SIZE}
      fill="var(--color-fg)"
    >
      {lines.map((line, i) => (
        <tspan key={line} x={LEFT} y={top + i * TITLE_LEADING}>
          {line}
        </tspan>
      ))}
    </text>
  )
}

/** Her Nota, the star and "4", under its label. */
function Rating({ rating, y }: { rating: string; y: number }) {
  return (
    <>
      <CardLine
        x={LEFT}
        y={y}
        role="overline"
        size={26}
        fill="var(--color-fg-2)"
      >
        NOTA
      </CardLine>
      <CardStars x={LEFT} y={y + 76} role="display" size={72}>
        {rating}
      </CardStars>
    </>
  )
}

export function HistoryLinkCard({
  who,
  title,
  year,
  rating,
  poster,
  label,
}: {
  /** "Ana viu", "Ana reviu". */
  who: string
  title: string
  year: number | null
  /** "4,5", beside its star, or null without a Nota. */
  rating: string | null
  /** TMDB's poster, or null: the spine with the initial. */
  poster: string | null
  /** What the screen reader hears. */
  label: string
}) {
  const lines = wrapText(title, WIDTH, TITLE_SIZE, 2, CONDENSED)
  const titleTop = 196
  const titleEnd = titleTop + (lines.length - 1) * TITLE_LEADING
  const yearY = titleEnd + 60
  return (
    <LinkCard label={label}>
      <CardPoster title={title} poster={poster} {...POSTER} />
      <CardLine x={LEFT} y={112} role="title" size={40}>
        {fitText(who, WIDTH, 40, ARCHIVO)}
      </CardLine>
      <TitleLines lines={lines} top={titleTop} />
      {year !== null && (
        <CardLine
          x={LEFT}
          y={yearY}
          role="body"
          size={34}
          fill="var(--color-fg-2)"
        >
          {String(year)}
        </CardLine>
      )}
      {rating !== null && (
        <Rating rating={rating} y={(year === null ? titleEnd : yearY) + 84} />
      )}
    </LinkCard>
  )
}
