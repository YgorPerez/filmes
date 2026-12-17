import { CONDENSED, fontOf, wrapText } from './card-text'
import { CardMark, LinkCard } from './link-card'

// The default link preview (#1994, map #1993): what WhatsApp shows of a Finder link that has no card of its own.
// The tagline on the left, in the display type, the F large on the right, the wordmark under them, in the room with
// the lights down. Drawn from this component, never a hand-made picture (`/cartao/finder.jpg`).

/** The tagline's lines: 60px condensed, up to five, left of the F. */
const LINES = 5
const SIZE = 60
const LEADING = 70

export function DefaultLinkCard({
  name,
  tagline,
}: {
  /** The site's name, what the screen reader hears first. */
  name: string
  tagline: string
}) {
  const lines = wrapText(tagline, 640, SIZE, LINES, CONDENSED)
  const top = 300 - ((lines.length - 1) * LEADING) / 2
  return (
    <LinkCard label={`${name}: ${tagline}`}>
      <text
        {...fontOf(CONDENSED)}
        fontWeight={800}
        fontSize={SIZE}
        letterSpacing={-0.01 * SIZE}
        fill="var(--color-fg)"
      >
        {lines.map((line, i) => (
          <tspan key={line} x={64} y={top + i * LEADING}>
            {line}
          </tspan>
        ))}
      </text>
      <CardMark x={792} y={128} size={320} />
    </LinkCard>
  )
}
