import { CONDENSED, fitText, fontOf } from './card-text'
import { CardLine, CardPoster, LinkCard } from './link-card'
import type { CardFilm } from './profile-link-card'

// The link preview of a public Lista (#1999, map #1993): its title, whose it is and its first posters in its order,
// each with its place when the Lista is numbered, as WhatsApp shows `/u/<handle>/lista/<id>` before anyone taps it.
// Only what a visitor reads on the page (ADR 0015): the server draws it from `listGet` with no viewer
// (`/cartao/lista/<handle>/<id>.jpg`).

/** What the card shows, as plain data: its hash is the image's `v`. */
export interface ListCardShows {
  /** Bumped when the drawing changes and the data does not. */
  readonly revision: number
  readonly title: string
  /** "Uma Lista de Ana". */
  readonly owner: string
  /** "12 filmes, numerada". */
  readonly count: string
  readonly ranked: boolean
  /** Its first films, in its order. */
  readonly films: readonly CardFilm[]
  /** What the screen reader hears: the title and the description. */
  readonly label: string
}

/** The posters' row: five at most, 200×300, from the card's left edge. */
const ROW = 5
const WIDTH = 200
const HEIGHT = 300
const GAP = 18
const LEFT = 64
const TOP = 190
const LINE = 1072
/** A numbered Lista's place, a velvet disc on the poster's corner. */
const PLACE = 56

export function ListLinkCard({
  title,
  owner,
  count,
  ranked,
  films,
  label,
}: Omit<ListCardShows, 'revision'>) {
  const x = (i: number) => LEFT + i * (WIDTH + GAP)
  return (
    <LinkCard label={label}>
      <CardLine x={LEFT} y={112} role="display" size={60}>
        {fitText(title, LINE, 60, CONDENSED)}
      </CardLine>
      <CardLine x={LEFT} y={160} role="body" size={30} fill="var(--color-fg-2)">
        {fitText(owner, LINE, 30)}
      </CardLine>
      {films.slice(0, ROW).map((film, i) => (
        <g key={film.id}>
          <CardPoster
            title={film.title}
            poster={film.poster}
            x={x(i)}
            y={TOP}
            width={WIDTH}
            height={HEIGHT}
          />
          {ranked && <Place x={x(i) + 12} y={TOP + 12} place={i + 1} />}
        </g>
      ))}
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

/** A film's place on a numbered Lista. */
function Place({ x, y, place }: { x: number; y: number; place: number }) {
  return (
    <g>
      <rect
        x={x}
        y={y}
        width={PLACE}
        height={PLACE}
        rx={PLACE / 2}
        fill="var(--color-brand)"
      />
      <text
        x={x + PLACE / 2}
        y={y + PLACE / 2 + 12}
        textAnchor="middle"
        {...fontOf(CONDENSED)}
        fontWeight={800}
        fontSize={34}
        fill="var(--color-on-brand)"
      >
        {place}
      </text>
    </g>
  )
}
