import type { PublicYearInReview, StatsFilm } from '@filmes/engine'
import { formatNumber } from './kit/format-number'
import { YEAR_IN_REVIEW_CARD } from './year-in-review-card.copy'

// The Retrospectiva's share image (#628, map #586): her year on the tape's
// black case, as one SVG the server turns into a PNG
// (`platform/year-in-review-image.ts`) and the stories draw as it is. Two
// formats: `story` (1080×1920, a phone's story) and `og` (1200×630, the
// link's preview in WhatsApp). Only what her Perfil shows of the year: the
// numbers, her highest Notas (or the first and the last film, without
// Notas), the posters from TMDB with its name under them.
//
// The colours are the DESIGN.md tokens as `var(--color-*)`: the browser
// reads them from `tokens.css`, the server writes the light values in
// before rendering. Text never wraps in an SVG, so each line is cut to its
// width by an estimate of Rubik's letters.

export type CardFormat = 'story' | 'og'

export const CARD_SIZE: Readonly<
  Record<CardFormat, { readonly width: number; readonly height: number }>
> = {
  story: { width: 1080, height: 1920 },
  og: { width: 1200, height: 630 },
}

/** The films the card shows: her highest Notas, else the first and the
 * last of the year. */
export const cardFilms = (
  review: PublicYearInReview,
  format: CardFormat,
): ReadonlyArray<StatsFilm> => {
  const films =
    review.top.length > 0
      ? review.top
      : [review.first, review.last].filter(
          (film, i, all): film is NonNullable<typeof film> =>
            film !== null &&
            all.findIndex((other) => other?.filmId === film.filmId) === i,
        )
  return films.slice(0, format === 'story' ? 5 : 3)
}

const RUBIK = 'Rubik'
const MARKER = 'Permanent Marker'

/** Rubik's mean letter width, in ems: enough to cut a title before the
 * card's edge, never exact. */
const EM = 0.52

/** The letters of `text` as a reader sees them (an accent with its
 * letter). */
const lettersOf = (text: string) =>
  Array.from(
    new Intl.Segmenter('pt-BR', { granularity: 'grapheme' }).segment(text),
    (part) => part.segment,
  )

/** `text` cut with "…" to fit `width` pixels at `size`. */
export const fitText = (text: string, width: number, size: number): string => {
  const letters = Math.floor(width / (size * EM))
  const chars = lettersOf(text)
  return chars.length <= letters
    ? text
    : `${chars
        .slice(0, Math.max(1, letters - 1))
        .join('')
        .trimEnd()}…`
}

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
        rx={8}
        fill="var(--color-case-ink-2)"
      />
      <text
        x={x + width / 2}
        y={y + height / 2 + width / 9}
        textAnchor="middle"
        fontFamily={RUBIK}
        fontWeight={800}
        fontSize={width / 3}
        fill="var(--color-case)"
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
      className="h-auto max-w-full"
    >
      <rect width={width} height={height} fill="var(--color-case)" />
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
      <text
        x={80}
        y={170}
        fontFamily={RUBIK}
        fontWeight={800}
        fontSize={52}
        letterSpacing={6}
        fill="var(--color-case-ink-2)"
      >
        {copy.heading}
      </text>
      <text
        x={72}
        y={430}
        fontFamily={MARKER}
        fontSize={250}
        fill="var(--color-sticker-yellow)"
      >
        {review.year}
      </text>
      <text
        x={80}
        y={540}
        fontFamily={RUBIK}
        fontWeight={800}
        fontSize={72}
        fill="var(--color-case-ink)"
      >
        {fitText(review.name, 920, 72)}
      </text>
      {numbers.map((number, i) => (
        <g key={number.label}>
          <text
            x={80 + i * 320}
            y={700}
            fontFamily={RUBIK}
            fontWeight={800}
            fontSize={96}
            fill="var(--color-case-ink)"
          >
            {formatNumber(number.value)}
          </text>
          <text
            x={80 + i * 320}
            y={756}
            fontFamily={RUBIK}
            fontWeight={500}
            fontSize={34}
            fill="var(--color-case-ink-2)"
          >
            {number.label}
          </text>
        </g>
      ))}
      {films.length > 0 && (
        <text
          x={80}
          y={900}
          fontFamily={MARKER}
          fontSize={60}
          fill="var(--color-sticker-yellow)"
        >
          {review.top.length > 0 ? copy.top : copy.firstAndLast}
        </text>
      )}
      {films.map((film, i) => {
        const y = 950 + i * 160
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
            <text
              x={208}
              y={y + 62}
              fontFamily={RUBIK}
              fontWeight={800}
              fontSize={44}
              fill="var(--color-case-ink)"
            >
              {fitText(titleOf(film), 792, 44)}
            </text>
            <text
              x={208}
              y={y + 116}
              fontFamily={RUBIK}
              fontWeight={500}
              fontSize={34}
              fill="var(--color-case-ink-2)"
            >
              {detailOf(film)}
            </text>
          </g>
        )
      })}
      <text
        x={80}
        y={1820}
        fontFamily={RUBIK}
        fontWeight={500}
        fontSize={34}
        fill="var(--color-case-ink)"
      >
        {fitText(address, 920, 34)}
      </text>
      <text
        x={80}
        y={1866}
        fontFamily={RUBIK}
        fontWeight={500}
        fontSize={26}
        fill="var(--color-case-ink-2)"
      >
        {copy.posters}
      </text>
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
      <text
        x={60}
        y={110}
        fontFamily={RUBIK}
        fontWeight={800}
        fontSize={34}
        letterSpacing={4}
        fill="var(--color-case-ink-2)"
      >
        {copy.heading}
      </text>
      <text
        x={54}
        y={290}
        fontFamily={MARKER}
        fontSize={170}
        fill="var(--color-sticker-yellow)"
      >
        {review.year}
      </text>
      <text
        x={60}
        y={370}
        fontFamily={RUBIK}
        fontWeight={800}
        fontSize={52}
        fill="var(--color-case-ink)"
      >
        {fitText(review.name, 480, 52)}
      </text>
      <text
        x={60}
        y={450}
        fontFamily={RUBIK}
        fontWeight={800}
        fontSize={36}
        fill="var(--color-case-ink)"
      >
        {fitText(
          copy.summary(review.totals.films, hours),
          films.length > 0 ? 480 : 1080,
          36,
        )}
      </text>
      <text
        x={60}
        y={556}
        fontFamily={RUBIK}
        fontWeight={500}
        fontSize={26}
        fill="var(--color-case-ink)"
      >
        {fitText(address.split('/')[0] ?? address, 480, 26)}
      </text>
      <text
        x={60}
        y={592}
        fontFamily={RUBIK}
        fontWeight={500}
        fontSize={20}
        fill="var(--color-case-ink-2)"
      >
        {copy.posters}
      </text>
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
            <text
              x={x}
              y={462}
              fontFamily={RUBIK}
              fontWeight={500}
              fontSize={22}
              fill="var(--color-case-ink)"
            >
              {fitText(titleOf(film), 180, 22)}
            </text>
            <text
              x={x}
              y={494}
              fontFamily={RUBIK}
              fontWeight={500}
              fontSize={20}
              fill="var(--color-case-ink-2)"
            >
              {detailOf(film)}
            </text>
          </g>
        )
      })}
    </>
  )
}
