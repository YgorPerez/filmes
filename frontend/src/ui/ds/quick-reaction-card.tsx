import { CONDENSED, wrapText } from './card-text'
import { StarShape } from './icons'
import { CardLine, CardPoster, LinkCard } from './link-card'

// The Como foi link's preview (#1998, map #1993): "Como foi A Chegada?" beside the film's poster, with "Dá a nota
// em 1 toque" over the five stars she taps on the page. The film alone: never her name, her Nota or the Session,
// because the card's address carries no key and anyone may draw it.

/** The poster, 2:3, on the card's left. */
const POSTER = { x: 64, y: 48, width: 288, height: 432 } as const

/** The words, right of the poster. */
const LEFT = 416
const WIDTH = 720
const TITLE_SIZE = 76
const TITLE_LINES = 3
const LINE_HEIGHT = 84

/** The scale's stars. */
const STARS = [0, 1, 2, 3, 4]
const STAR = 88
const STAR_GAP = 24

export function QuickReactionCard({
  title,
  line,
  film,
}: {
  /** "Como foi A Chegada?". */
  title: string
  /** "Dá a nota em 1 toque". */
  line: string
  /** The film's Catálogo title and TMDB poster. */
  film: { title: string; poster: string | null }
}) {
  const lines = wrapText(title, WIDTH, TITLE_SIZE, TITLE_LINES, CONDENSED)
  const below = 116 + (lines.length - 1) * LINE_HEIGHT
  return (
    <LinkCard label={`${title}: ${line}`}>
      <CardPoster title={film.title} poster={film.poster} {...POSTER} />
      {lines.map((text, i) => (
        <CardLine
          key={text}
          x={LEFT}
          y={116 + i * LINE_HEIGHT}
          role="display"
          size={TITLE_SIZE}
        >
          {text}
        </CardLine>
      ))}
      <CardLine
        x={LEFT}
        y={below + 72}
        role="body"
        size={36}
        fill="var(--color-fg-2)"
      >
        {line}
      </CardLine>
      <Scale y={below + 112} />
    </LinkCard>
  )
}

/** The five empty stars the page asks for. */
function Scale({ y }: { y: number }) {
  const scale = STAR / 18
  return (
    <g
      fill="none"
      stroke="var(--color-line-strong)"
      strokeWidth={1.5}
      strokeLinejoin="round"
    >
      {STARS.map((n) => (
        // The star starts 3 in and 3 down its box of 24.
        <g
          key={n}
          transform={`translate(${LEFT + n * (STAR + STAR_GAP) - 3 * scale} ${y - 3 * scale}) scale(${scale})`}
        >
          <StarShape />
        </g>
      ))}
    </g>
  )
}
