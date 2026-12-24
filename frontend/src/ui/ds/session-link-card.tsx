import { CONDENSED, fitText, fontOf } from './card-text'
import { CardLine, CardPoster, LinkCard } from './link-card'

// The Link da Sessão's preview (#1997, map #1993): who calls, the page's own title, over the posters of tonight's
// list, as WhatsApp shows the link before anyone taps it. Never a Voto or another Presente: the card is drawn for
// whoever holds its address, and that address opens nothing else.

/** The posters' row: five at most, 200×300, from the card's left edge. */
const ROW = 5
const WIDTH = 200
const HEIGHT = 300
const GAP = 18
const LEFT = 64
const TOP = 150

export function SessionLinkCard({
  title,
  count,
  films,
}: {
  /** "Bruno chamou você pra escolher o filme", the page's title. */
  title: string
  /** "10 filmes na lista". */
  count: string
  /** The current list, in its order. */
  films: readonly { id: string; title: string; poster: string | null }[]
}) {
  // A list longer than the row keeps its last place for how many more.
  const more = films.length > ROW ? films.length - (ROW - 1) : 0
  const shown = more > 0 ? films.slice(0, ROW - 1) : films
  const x = (i: number) => LEFT + i * (WIDTH + GAP)
  return (
    <LinkCard label={`${title}: ${count}`}>
      <CardLine x={LEFT} y={112} role="display" size={60}>
        {fitText(title, 1072, 60, CONDENSED)}
      </CardLine>
      {shown.map((film, i) => (
        <CardPoster
          key={film.id}
          title={film.title}
          poster={film.poster}
          x={x(i)}
          y={TOP}
          width={WIDTH}
          height={HEIGHT}
        />
      ))}
      {more > 0 && <MoreTile x={x(ROW - 1)} more={more} />}
      <CardLine
        x={1136}
        y={574}
        role="body"
        size={30}
        fill="var(--color-fg-2)"
        anchor="end"
      >
        {count}
      </CardLine>
    </LinkCard>
  )
}

/** The row's last place for a longer list: how many more films. */
function MoreTile({ x, more }: { x: number; more: number }) {
  return (
    <g>
      <rect
        x={x}
        y={TOP}
        width={WIDTH}
        height={HEIGHT}
        rx={6}
        fill="var(--color-sunken)"
        stroke="var(--color-line)"
        strokeWidth={2}
      />
      <text
        x={x + WIDTH / 2}
        y={TOP + HEIGHT / 2 + 28}
        textAnchor="middle"
        {...fontOf(CONDENSED)}
        fontWeight={800}
        fontSize={84}
        fill="var(--color-fg)"
      >
        +{more}
      </text>
    </g>
  )
}
