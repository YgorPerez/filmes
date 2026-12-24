import type { YearHighlights } from '@filmes/engine'
import {
  nothingSeen,
  STATS_KINDS,
  statsPage,
  type StatsCount,
  type StatsKind,
  type StatsValues,
} from '@filmes/finder/stats-page'
import { starsText } from '@filmes/finder/stars'
import { CONDENSED, fitText, wrapText } from './ds/card-text'
import { CardLine, CardPoster, CardStars } from './ds/link-card'
import { yearInReviewTitle } from './page-pending'

// The Retrospectiva's share image (#628, map #586): her year as one SVG the server turns into a PNG
// (`platform/card-image.ts`) and the stories draw as it is. Two formats: `story` (1080×1920, a phone's
// story) and `og` (1200×630, the link's preview in WhatsApp). It tells the kind of the page (#3324, spec #3290), and only
// what her Perfil shows of it: the time over her posters, the counts under it, in the words of `stats-page.ts`, and her
// highest Notas (or the first and the last title, without Notas), with TMDB's name under them, once a poster came.
//
// It is the app's room (DESIGN.md, "Sala de cinema", #1370): ink on the paper canvas, the velvet for the one accent, and
// the wall of posters with the lights down, as on the page. Archivo condensed for the year, the numbers and the titles,
// Archivo for the words, in the app's type scale grown to the card. The colours are the tokens as `var(--color-*)`: the
// browser reads them from `ds/tokens.css`, the server writes the same values in before rendering. Text never wraps in an
// SVG, so each line is cut to its width by an estimate of Archivo's letters.

export type CardFormat = 'story' | 'og'

const COPY = {
  heading: 'RETROSPECTIVA',
  top: 'As maiores Notas',
  firstAndLast: 'O primeiro e o último',
  /** TMDB's name where its posters are (the credits' rule). */
  posters: 'Pôsteres: TMDB',
}

type CardTitle = YearHighlights['top'][number]
/** Each title's poster, by its IMDb id; none without one. */
type Posters = Readonly<Record<string, string>>

/** The titles the card lists: her highest Notas, else the first and the
 * last of the year. */
export const cardTitles = (
  { top, first, last }: YearHighlights,
  format: CardFormat,
): ReadonlyArray<CardTitle> => {
  const titles =
    top.length > 0
      ? top
      : [first, last].filter(
          (title, i, all): title is NonNullable<typeof title> =>
            title !== null &&
            all.findIndex((other) => other?.filmId === title.filmId) === i,
        )
  return titles.slice(0, format === 'story' ? 5 : 3)
}

/** The kind, where the card tells one: "Séries". */
const kindLabel = (kind: StatsKind) =>
  kind === 'all'
    ? null
    : (STATS_KINDS.find((one) => one.kind === kind)?.label ?? null)

export interface YearInReviewCardProps {
  name: string
  year: number
  /** What it tells of the year, as the page that shares it. */
  kind: StatsKind
  /** The numbers of the kind in the year. */
  values: StatsValues
  highlights: YearHighlights
  /** The posters behind the time. */
  wall: ReadonlyArray<string>
  format: CardFormat
  posters: Posters
  /** Where her Retrospectiva is, without the scheme. */
  address: string
}

/** What both formats draw. */
interface Told {
  name: string
  year: number
  heading: string
  time: { value: string; label: string }
  counts: ReadonlyArray<StatsCount>
  /** In place of the counts and the titles, with nothing of the kind. */
  nothing: string | null
  titles: ReadonlyArray<CardTitle>
  titlesHeading: string
  wall: ReadonlyArray<string>
  posters: Posters
  address: string
  /** "Pôsteres: TMDB" credits only what it shows, never a row of spines
   * (#1106). */
  credit: string | null
}

const toldOf = ({
  name,
  year,
  kind,
  values,
  highlights,
  wall,
  format,
  posters,
  address,
}: YearInReviewCardProps): Told => {
  const scope = { own: false, name, kind, year }
  const { time, counts } = statsPage(values, scope)
  const titles = cardTitles(highlights, format)
  const label = kindLabel(kind)
  return {
    name,
    year,
    heading: [COPY.heading, label?.toLocaleUpperCase('pt-BR')]
      .filter(Boolean)
      .join(' · '),
    time,
    counts,
    nothing: values.titles === 0 ? nothingSeen(scope) : null,
    titles,
    titlesHeading: (highlights.top.length > 0
      ? COPY.top
      : COPY.firstAndLast
    ).toLocaleUpperCase('pt-BR'),
    wall,
    posters,
    address,
    credit:
      wall.length > 0 || titles.some(({ filmId }) => filmId in posters)
        ? COPY.posters
        : null,
  }
}

/** What a screen reader hears of the card: "Retrospectiva de 2025 de Ana,
 * Séries: 53 h na frente da tela, 3 séries, 71 episódios." */
const spoken = (
  { name, year, time, counts, nothing }: Told,
  kind: StatsKind,
) => {
  const whose = [yearInReviewTitle(name, year), kindLabel(kind)]
    .filter(Boolean)
    .join(', ')
  const said = [
    `${time.value} ${time.label}`,
    ...counts.map(({ value, label }) => `${value} ${label}`),
  ]
  return `${whose}: ${nothing ?? `${said.join(', ')}.`}`
}

const CARD_SIZE: Readonly<
  Record<CardFormat, { readonly width: number; readonly height: number }>
> = {
  story: { width: 1080, height: 1920 },
  og: { width: 1200, height: 630 },
}

export function YearInReviewCard(props: YearInReviewCardProps) {
  const { width, height } = CARD_SIZE[props.format]
  const told = toldOf(props)
  const Format = props.format === 'story' ? Story : Preview
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={spoken(told, props.kind)}
      // The image is always the light room, as the PNG: a dark page
      // around it does not darken the card.
      data-theme="light"
      className="h-auto max-w-full"
    >
      <rect width={width} height={height} fill="var(--color-canvas)" />
      <g aria-hidden="true">
        <Format told={told} />
      </g>
    </svg>
  )
}

/** The time in front of the screen over her posters, across the card and
 * with the lights down, under the velvet seat's edge, the card's one accent.
 * A short row stands at the right, whole, and leaves the words the dark. */
function Wall({
  told: { time, wall },
  width,
  height,
  edge,
  columns,
  margin,
  size,
}: {
  told: Told
  width: number
  height: number
  edge: number
  columns: number
  margin: number
  /** The time's letters. */
  size: number
}) {
  const shown = wall.slice(0, columns)
  const column = width / columns
  return (
    <>
      <svg y={edge} width={width} height={height} data-theme="dark">
        <defs>
          {/* The page's `.wall-shade`. */}
          <linearGradient id="wall-shade" x1="0" y1="1" x2="0" y2="0">
            <stop offset="0.15" stopColor="var(--color-raised)" />
            <stop
              offset="0.45"
              stopColor="var(--color-raised)"
              stopOpacity="0.8"
            />
            <stop
              offset="1"
              stopColor="var(--color-raised)"
              stopOpacity="0.1"
            />
          </linearGradient>
        </defs>
        <rect width={width} height={height} fill="var(--color-raised)" />
        {shown.map((poster, i) => (
          <image
            key={poster}
            href={poster}
            x={width - (shown.length - i) * column}
            width={column}
            height={height}
            preserveAspectRatio="xMidYMid slice"
          />
        ))}
        <rect width={width} height={height} fill="url(#wall-shade)" />
        <CardLine
          x={margin}
          y={height - size * 0.62}
          role="display"
          size={size}
        >
          {time.value}
        </CardLine>
        <CardLine
          x={margin}
          y={height - size * 0.22}
          role="body"
          size={size * 0.26}
        >
          {time.label}
        </CardLine>
      </svg>
      <rect width={width} height={edge} fill="var(--color-brand)" />
    </>
  )
}

/** The counts in columns of `step`, or what it says without any. */
function Numbers({
  told: { counts, nothing },
  x,
  y,
  step,
  size,
  small,
}: {
  told: Told
  x: number
  /** The numbers' baseline. */
  y: number
  step: number
  size: number
  /** The words' letters. */
  small: number
}) {
  const quiet = {
    role: 'body',
    size: small,
    fill: 'var(--color-fg-2)',
  } as const
  if (nothing !== null)
    return wrapText(nothing, step * 4, small, 2).map((line, i) => (
      <CardLine key={line} {...quiet} x={x} y={y + i * small * 1.4}>
        {line}
      </CardLine>
    ))
  return counts.map(({ key, value, label }, i) => (
    <g key={key}>
      <CardLine x={x + i * step} y={y} role="display" size={size}>
        {value}
      </CardLine>
      <CardLine {...quiet} x={x + i * step} y={y + small * 1.5}>
        {label}
      </CardLine>
    </g>
  ))
}

/** One of the titles: its poster, its name, then her Nota and the year. */
function TitleRow({
  title,
  poster,
  x,
  y,
  width,
  height,
  largest,
}: {
  title: CardTitle
  poster: string | null
  x: number
  y: number
  /** Of the whole row. */
  width: number
  height: number
  /** The row its words grow to: past it, only the poster does. */
  largest: number
}) {
  const name = title.title ?? title.filmId
  const poster2by3 = (height * 2) / 3
  const words = Math.min(height, largest)
  const middle = y + height / 2
  const left = x + poster2by3 + words / 6
  const size = words * 0.36
  const year = title.year === null ? '' : `${title.year}`
  const detail = {
    x: left,
    y: middle + words * 0.29,
    role: 'body',
    size: words * 0.24,
    fill: 'var(--color-fg-2)',
  } as const
  return (
    <>
      <CardPoster
        title={name}
        poster={poster}
        x={x}
        y={y}
        width={poster2by3}
        height={height}
      />
      <CardLine x={left} y={middle - words * 0.07} role="display" size={size}>
        {fitText(name, x + width - left, size, CONDENSED)}
      </CardLine>
      {title.rating === null ? (
        <CardLine {...detail}>{year}</CardLine>
      ) : (
        <CardStars {...detail}>
          {[starsText(title.rating), year].filter(Boolean).join(' · ')}
        </CardStars>
      )}
    </>
  )
}

/** The titles down the card, under what they are: fewer of them stand
 * taller. */
function Titles({
  told: { titles, titlesHeading, posters },
  x,
  y,
  room,
  gap,
  tallest,
  small,
  ...row
}: {
  told: Told
  x: number
  /** The heading's baseline. */
  y: number
  /** What the rows share, under the heading. */
  room: number
  gap: number
  tallest: number
  /** The heading's letters. */
  small: number
  width: number
  largest: number
}) {
  if (titles.length === 0) return null
  const height = Math.min(tallest, room / titles.length - gap)
  return (
    <>
      <CardLine
        x={x}
        y={y}
        role="overline"
        size={small}
        fill="var(--color-brand-ink)"
      >
        {titlesHeading}
      </CardLine>
      {titles.map((title, i) => (
        <TitleRow
          key={title.filmId}
          title={title}
          poster={posters[title.filmId] ?? null}
          x={x}
          y={y + small * 0.8 + i * (height + gap)}
          height={height}
          {...row}
        />
      ))}
    </>
  )
}

/** 1080×1920: the wall, whose year it is, the counts, then the titles down
 * the card. */
function Story({ told }: { told: Told }) {
  return (
    <>
      <Wall
        told={told}
        width={1080}
        height={440}
        edge={24}
        columns={4}
        margin={80}
        size={150}
      />
      <CardLine
        x={80}
        y={550}
        role="overline"
        size={36}
        fill="var(--color-brand-ink)"
      >
        {told.heading}
      </CardLine>
      <CardLine x={74} y={700} role="display" size={170}>
        {told.year}
      </CardLine>
      <CardLine x={80} y={786} role="display" size={72}>
        {fitText(told.name, 920, 72, CONDENSED)}
      </CardLine>
      <Numbers told={told} x={80} y={906} step={230} size={88} small={32} />
      <Titles
        told={told}
        x={80}
        y={1046}
        room={730}
        gap={14}
        tallest={300}
        small={32}
        width={920}
        largest={190}
      />
      <CardLine x={80} y={1846} role="title" size={32}>
        {fitText(told.address, 920, 32)}
      </CardLine>
      {told.credit !== null && (
        <CardLine
          x={80}
          y={1886}
          role="body"
          size={24}
          fill="var(--color-fg-2)"
        >
          {told.credit}
        </CardLine>
      )}
    </>
  )
}

/** 1200×630: the wall, then whose year it is and the counts on the left and
 * the titles on the right. */
function Preview({ told }: { told: Told }) {
  return (
    <>
      <Wall
        told={told}
        width={1200}
        height={270}
        edge={16}
        columns={6}
        margin={60}
        size={120}
      />
      <CardLine
        x={60}
        y={340}
        role="overline"
        size={24}
        fill="var(--color-brand-ink)"
      >
        {told.heading}
      </CardLine>
      <CardLine x={57} y={426} role="display" size={100}>
        {told.year}
      </CardLine>
      <CardLine x={60} y={474} role="display" size={44}>
        {fitText(told.name, 540, 44, CONDENSED)}
      </CardLine>
      <Numbers told={told} x={60} y={536} step={135} size={44} small={20} />
      <CardLine x={60} y={606} role="title" size={20}>
        {fitText(told.address.split('/')[0] ?? told.address, 540, 20)}
      </CardLine>
      <Titles
        told={told}
        x={660}
        y={340}
        room={228}
        gap={10}
        tallest={132}
        small={24}
        width={480}
        largest={92}
      />
      {told.credit !== null && (
        <CardLine
          x={1140}
          y={606}
          anchor="end"
          role="body"
          size={18}
          fill="var(--color-fg-2)"
        >
          {told.credit}
        </CardLine>
      )}
    </>
  )
}
