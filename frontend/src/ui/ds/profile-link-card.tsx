import { CONDENSED, fitText } from './card-text'
import { CardLine, CardPoster, LinkCard } from './link-card'

// The link preview of a Perfil (#1999, map #1993): her name, "No Finder desde" and her Favoritos as posters, in her
// order, as WhatsApp shows `/u/<handle>` before anyone taps it. Only what the Perfil shows a visitor (ADR 0012,
// ADR 0015): the server draws it from `publicProfile` with no viewer (`/cartao/perfil/<handle>.jpg`).

/** A film on the card: its title (the spine's initial) and poster. */
export interface CardFilm {
  readonly id: string
  readonly title: string
  /** TMDB's poster, or null: the spine with the initial. */
  readonly poster: string | null
}

/** What the card shows, as plain data: its hash is the image's `v`. */
export interface ProfileCardShows {
  /** Bumped when the drawing changes and the data does not. */
  readonly revision: number
  readonly name: string
  /** "No Finder desde 3 mar 2026". */
  readonly since: string
  /** Her Favoritos, up to 4, in her order. */
  readonly favorites: readonly CardFilm[]
  /** What the screen reader hears: her name and the description. */
  readonly label: string
}

/** The Favoritos' row: four at most, 200×300, from the card's left edge. */
const WIDTH = 200
const HEIGHT = 300
const GAP = 24
const LEFT = 64
const TOP = 190
const LINE = 1072

export function ProfileLinkCard({
  name,
  since,
  favorites,
  label,
}: Omit<ProfileCardShows, 'revision'>) {
  // With no Favorito, her name alone fills the room.
  const empty = favorites.length === 0
  const size = empty ? 104 : 64
  return (
    <LinkCard label={label}>
      <CardLine x={LEFT} y={empty ? 300 : 112} role="display" size={size}>
        {fitText(name, LINE, size, CONDENSED)}
      </CardLine>
      <CardLine
        x={LEFT}
        y={empty ? 364 : 160}
        role="body"
        size={30}
        fill="var(--color-fg-2)"
      >
        {fitText(since, LINE, 30)}
      </CardLine>
      {favorites.slice(0, 4).map((film, i) => (
        <CardPoster
          key={film.id}
          title={film.title}
          poster={film.poster}
          x={LEFT + i * (WIDTH + GAP)}
          y={TOP}
          width={WIDTH}
          height={HEIGHT}
        />
      ))}
    </LinkCard>
  )
}
