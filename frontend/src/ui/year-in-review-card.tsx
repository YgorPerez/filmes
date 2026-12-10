import type { PublicYearInReview, StatsFilm } from '@filmes/engine'
import { formatNumber } from './kit/format-number'
import { YEAR_IN_REVIEW_CARD } from './year-in-review-card.copy'
import { cardFilms, type CardFormat } from './year-in-review-card-films'

// The Retrospectiva's share image (#628, map #586): her year as one SVG the
// server turns into a PNG (`platform/year-in-review-image.ts`) and the
// stories draw as it is. Two formats: `story` (1080×1920, a phone's story)
// and `og` (1200×630, the link's preview in WhatsApp). Only what her Perfil
// shows of the year: the numbers, her highest Notas (or the first and the
// last film, without Notas), the posters from TMDB with its name under
// them, once one came.
//
// It is the app's room (DESIGN.md, "Sala de cinema", #1370): ink on the
// paper canvas, the velvet for the one accent, Archivo condensed for the
// year, the numbers and the titles, Archivo for the words, in the app's
// type scale grown to the card. The colours are the tokens as
// `var(--color-*)`: the browser reads them from `ds/tokens.css`, the server
// writes the same light values in before rendering. Text never wraps in an SVG,
// so each line is cut to its width by an estimate of Archivo's letters.

const CARD_SIZE: Readonly<
  Record<CardFormat, { readonly width: number; readonly height: number }>
> = {
  story: { width: 1080, height: 1920 },
  og: { width: 1200, height: 630 },
}

/** Archivo at the display's width (titles, numbers) and at the reading
 * one (words), the two TTFs the server hands to resvg. */
const CONDENSED = 'Archivo Condensed'
const ARCHIVO = 'Archivo'

/** Archivo's mean letter width, in ems, by width: enough to cut a title
 * before the card's edge, never exact. */
const EM = { [CONDENSED]: 0.41, [ARCHIVO]: 0.52 } as const
type Family = keyof typeof EM

const GRAPHEMES = new Intl.Segmenter('pt-BR', { granularity: 'grapheme' })

/** The letters of `text` as a reader sees them (an accent with its
 * letter). */
const lettersOf = (text: string) =>
  Array.from(GRAPHEMES.segment(text), (part) => part.segment)

/** `text` cut with "…" to fit `width` pixels at `size`. */
const fitText = (
  text: string,
  width: number,
  size: number,
  family: Family = ARCHIVO,
): string => {
  const letters = Math.floor(width / (size * EM[family]))
  const chars = lettersOf(text)
  return chars.length <= letters
    ? text
    : `${chars
        .slice(0, Math.max(1, letters - 1))
        .join('')
        .trimEnd()}…`
}

/** Whether a poster came for one of the films: "Pôsteres: TMDB" credits
 * only what it shows, never a row of spines (#1106). */
const withPoster = (
  films: ReadonlyArray<StatsFilm>,
  posters: Readonly<Record<string, string | null>>,
) => films.some((film) => (posters[film.filmId] ?? null) !== null)

const titleOf = (film: StatsFilm) => film.title ?? film.filmId

/** The film's year and her Nota, the line under its title. */
const detailOf = (film: StatsFilm) =>
  [
    film.year === null ? null : `${film.year}`,
    film.rating === null ? null : YEAR_IN_REVIEW_CARD.rating(film.rating),
  ]
    .filter((part) => part !== null)
    .join(' · ')

function Poster({
  film,
  poster,
  x,
  y,
  width,
  height,
}: {
  film: StatsFilm
  poster: string | null
  x: number
  y: number
  width: number
  height: number
}) {
  // The spine under the poster: what shows when it has none or it fails.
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
      <text
        x={x + width / 2}
        y={y + height / 2 + width / 9}
        textAnchor="middle"
        fontFamily={CONDENSED}
        fontWeight={800}
        fontSize={width / 3}
        fill="var(--color-fg-2)"
      >
        {lettersOf(titleOf(film))[0]?.toLocaleUpperCase('pt-BR')}
      </text>
      {poster !== null && (
        <image
          href={poster}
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

/** One line of the card, in the app's type roles. */
function Line({
  x,
  y,
  role,
  size,
  children,
  fill = 'var(--color-fg)',
}: {
  x: number
  y: number
  role: 'display' | 'title' | 'body' | 'overline'
  size: number
  children: React.ReactNode
  fill?: string
}) {
  const type = ROLES[role]
  return (
    <text
      x={x}
      y={y}
      fontFamily={type.family}
      fontWeight={type.weight}
      fontSize={size}
      letterSpacing={type.tracking * size}
      fill={fill}
    >
      {children}
    </text>
  )
}

/** DESIGN.md's roles: display condensed 800 tracked in, titles 650,
 * words 500, the overline 650 tracked out. */
const ROLES = {
  display: { family: CONDENSED, weight: 800, tracking: -0.01 },
  title: { family: ARCHIVO, weight: 650, tracking: 0 },
  body: { family: ARCHIVO, weight: 500, tracking: 0 },
  overline: { family: ARCHIVO, weight: 650, tracking: 0.08 },
} as const

export function YearInReviewCard({
  review,
  format,
  posters,
  address,
}: {
  review: PublicYearInReview
  format: CardFormat
  /** Each film's poster, or null, by IMDb id. */
  posters: Readonly<Record<string, string | null>>
  /** Where her Retrospectiva is, without the scheme. */
  address: string
}) {
  const { width, height } = CARD_SIZE[format]
  const copy = YEAR_IN_REVIEW_CARD
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={copy.label(review)}
      // The image is always the light room, as the PNG: a dark page
      // around it does not darken the card.
      data-theme="light"
      className="h-auto max-w-full"
    >
      <rect width={width} height={height} fill="var(--color-canvas)" />
      {/* The velvet seat's edge, the card's one accent. */}
      <rect
        width={width}
        height={format === 'story' ? 24 : 16}
        fill="var(--color-brand)"
      />
      <g aria-hidden="true">
        {format === 'story' ? (
          <Story review={review} posters={posters} address={address} />
        ) : (
          <Preview review={review} posters={posters} address={address} />
        )}
      </g>
    </svg>
  )
}

type Part = {
  review: PublicYearInReview
  posters: Readonly<Record<string, string | null>>
  address: string
}

const hoursOf = (review: PublicYearInReview) =>
  Math.round(review.totals.minutes / 60)

/** 1080×1920: the header, three numbers, then the films down the card. */
function Story({ review, posters, address }: Part) {
  const copy = YEAR_IN_REVIEW_CARD
  const films = cardFilms(review, 'story')
  const hours = hoursOf(review)
  const numbers = [
    { value: review.totals.films, label: copy.films(review.totals.films) },
    { value: hours, label: copy.hours(hours) },
    {
      value: review.totals.viewings,
      label: copy.viewings(review.totals.viewings),
    },
  ]
  return (
    <>
      <Line
        x={80}
        y={170}
        role="overline"
        size={40}
        fill="var(--color-brand-ink)"
      >
        {copy.heading}
      </Line>
      <Line x={72} y={410} role="display" size={260}>
        {review.year}
      </Line>
      <Line x={80} y={520} role="display" size={84}>
        {fitText(review.name, 920, 84, CONDENSED)}
      </Line>
      <rect x={80} y={590} width={920} height={2} fill="var(--color-line)" />
      {numbers.map((number, i) => (
        <g key={number.label}>
          <Line x={80 + i * 320} y={730} role="display" size={120}>
            {formatNumber(number.value)}
          </Line>
          <Line
            x={80 + i * 320}
            y={786}
            role="body"
            size={34}
            fill="var(--color-fg-2)"
          >
            {number.label}
          </Line>
        </g>
      ))}
      <rect x={80} y={850} width={920} height={2} fill="var(--color-line)" />
      {films.length > 0 && (
        <Line
          x={80}
          y={950}
          role="overline"
          size={34}
          fill="var(--color-brand-ink)"
        >
          {(review.top.length > 0
            ? copy.top
            : copy.firstAndLast
          ).toLocaleUpperCase('pt-BR')}
        </Line>
      )}
      {films.map((film, i) => {
        const y = 1000 + i * 160
        return (
          <g key={film.filmId}>
            <Poster
              film={film}
              poster={posters[film.filmId] ?? null}
              x={80}
              y={y}
              width={96}
              height={144}
            />
            <Line x={208} y={y + 62} role="display" size={52}>
              {fitText(titleOf(film), 792, 52, CONDENSED)}
            </Line>
            <Line
              x={208}
              y={y + 116}
              role="body"
              size={34}
              fill="var(--color-fg-2)"
            >
              {detailOf(film)}
            </Line>
          </g>
        )
      })}
      <Line x={80} y={1820} role="title" size={34}>
        {fitText(address, 920, 34)}
      </Line>
      {withPoster(films, posters) && (
        <Line x={80} y={1866} role="body" size={26} fill="var(--color-fg-2)">
          {copy.posters}
        </Line>
      )}
    </>
  )
}

/** 1200×630: the header and the numbers on the left, the posters on the
 * right. */
function Preview({ review, posters, address }: Part) {
  const copy = YEAR_IN_REVIEW_CARD
  const films = cardFilms(review, 'og')
  const hours = hoursOf(review)
  const right = 1140
  return (
    <>
      <Line
        x={60}
        y={110}
        role="overline"
        size={28}
        fill="var(--color-brand-ink)"
      >
        {copy.heading}
      </Line>
      <Line x={54} y={290} role="display" size={180}>
        {review.year}
      </Line>
      <Line x={60} y={370} role="display" size={60}>
        {fitText(review.name, 480, 60, CONDENSED)}
      </Line>
      <Line x={60} y={450} role="title" size={36}>
        {fitText(
          copy.summary(review.totals.films, hours),
          films.length > 0 ? 480 : 1080,
          36,
        )}
      </Line>
      <Line x={60} y={556} role="title" size={26}>
        {fitText(address.split('/')[0] ?? address, 480, 26)}
      </Line>
      {withPoster(films, posters) && (
        <Line x={60} y={592} role="body" size={20} fill="var(--color-fg-2)">
          {copy.posters}
        </Line>
      )}
      {films.map((film, i) => {
        const x = right - (films.length - i) * 200 + 20
        return (
          <g key={film.filmId}>
            <Poster
              film={film}
              poster={posters[film.filmId] ?? null}
              x={x}
              y={150}
              width={180}
              height={270}
            />
            <Line x={x} y={462} role="display" size={26}>
              {fitText(titleOf(film), 180, 26, CONDENSED)}
            </Line>
            <Line x={x} y={494} role="body" size={20} fill="var(--color-fg-2)">
              {detailOf(film)}
            </Line>
          </g>
        )
      })}
    </>
  )
}
