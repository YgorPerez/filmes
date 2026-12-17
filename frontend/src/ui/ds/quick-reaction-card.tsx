import { CONDENSED, fontOf, wrapText } from './card-text'
import { CardLine, CardPoster, LinkCard } from './link-card'

// The Como foi link's preview (#1998, map #1993): "Como foi A Chegada?" beside the film's poster, with "Dá a nota
// em 1 toque" over the 1 to 10 scale she taps on the page. The film alone: never her name, her Nota or the Session,
// because the card's address carries no key and anyone may draw it.

/** The poster, 2:3, on the card's left. */
const POSTER = { x: 64, y: 48, width: 288, height: 432 } as const

/** The words, right of the poster. */
const LEFT = 416
const WIDTH = 720
const TITLE_SIZE = 76
const TITLE_LINES = 3
const LINE_HEIGHT = 84

/** The scale's ten cells, as wide as the words. */
const CELLS = 10
const CELL_GAP = 8
const CELL = (WIDTH - CELL_GAP * (CELLS - 1)) / CELLS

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

/** The 1 to 10 the page asks for, drawn as its cells. */
function Scale({ y }: { y: number }) {
  return (
    <g>
      {Array.from({ length: CELLS }, (_, i) => i + 1).map((n) => {
        const x = LEFT + (n - 1) * (CELL + CELL_GAP)
        return (
          <g key={n}>
            <rect
              x={x}
              y={y}
              width={CELL}
              height={CELL}
              rx={8}
              fill="var(--color-sunken)"
              stroke="var(--color-line)"
              strokeWidth={2}
            />
            <text
              x={x + CELL / 2}
              y={y + CELL / 2 + 12}
              textAnchor="middle"
              {...fontOf(CONDENSED)}
              fontWeight={800}
              fontSize={32}
              fill="var(--color-fg)"
            >
              {n}
            </text>
          </g>
        )
      })}
    </g>
  )
}
