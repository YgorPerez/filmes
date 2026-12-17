import { ARCHIVO, CONDENSED, fitText, fontOf } from './card-text'
import { CardLine, CardPoster, LinkCard } from './link-card'

// The name page's link preview (#1996, map #1993): what WhatsApp shows of `/nome/<QID>`. Her photo from TMDB in a
// circle on the left (her initials in it without one, as on the page, #1536), and on the right her main role, her
// name and the posters of that role's three most-voted films, over the brand. What it draws is
// `ui/name-preview.ts`'s `shows`.

/** The photo's circle. */
const PHOTO = { cx: 204, cy: 262, r: 140 }
/** The right column. */
const LEFT = 404
const WIDTH = 1200 - LEFT - 64
/** The posters, 2:3. */
const POSTER = { width: 180, height: 270, gap: 24, y: 254 }

/** Up to two initials, as the page's (`initialsOf` of `social-queries`). */
const initialsOf = (name: string) =>
  name
    .split(/\s+/u)
    .map((word) => word.replace(/[^\p{L}\p{N}]/gu, '').charAt(0))
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toLocaleUpperCase('pt-BR')

/** Her photo in the circle, over her initials, which show when there is
 * no photo or it does not come. */
function NamePhoto({ name, photo }: { name: string; photo: string | null }) {
  return (
    <>
      <defs>
        <clipPath id="name-card-photo">
          <circle {...PHOTO} />
        </clipPath>
      </defs>
      <circle
        {...PHOTO}
        fill="var(--color-sunken)"
        stroke="var(--color-line)"
        strokeWidth={2}
      />
      <text
        x={PHOTO.cx}
        y={PHOTO.cy + 40}
        textAnchor="middle"
        {...fontOf(CONDENSED)}
        fontWeight={800}
        fontSize={112}
        fill="var(--color-fg-2)"
      >
        {initialsOf(name)}
      </text>
      {photo !== null && (
        <image
          href={photo}
          x={PHOTO.cx - PHOTO.r}
          y={PHOTO.cy - PHOTO.r}
          width={PHOTO.r * 2}
          height={PHOTO.r * 2}
          // A portrait: the face is near the top.
          preserveAspectRatio="xMidYMin slice"
          clipPath="url(#name-card-photo)"
        />
      )}
    </>
  )
}

export function NameLinkCard({
  name,
  photo,
  role,
  films,
  description,
}: {
  name: string
  /** TMDB's photo, or null for the initials. */
  photo: string | null
  /** "Direção · 12 filmes"; null when she has no film. */
  role: string | null
  films: ReadonlyArray<{ id: string; title: string; poster: string | null }>
  /** What the screen reader hears after the name. */
  description: string
}) {
  return (
    <LinkCard label={`${name}: ${description}`}>
      <NamePhoto name={name} photo={photo} />
      {role !== null && (
        <CardLine
          x={LEFT}
          y={136}
          role="overline"
          size={26}
          fill="var(--color-fg-2)"
        >
          {fitText(role.toLocaleUpperCase('pt-BR'), WIDTH, 26, ARCHIVO)}
        </CardLine>
      )}
      <CardLine x={LEFT} y={220} role="display" size={76}>
        {fitText(name, WIDTH, 76, CONDENSED)}
      </CardLine>
      {films.map((film, i) => (
        <CardPoster
          key={film.id}
          title={film.title}
          poster={film.poster}
          x={LEFT + i * (POSTER.width + POSTER.gap)}
          y={POSTER.y}
          width={POSTER.width}
          height={POSTER.height}
        />
      ))}
    </LinkCard>
  )
}
