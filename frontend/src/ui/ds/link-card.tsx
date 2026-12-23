import type { ReactNode } from 'react'
import {
  ARCHIVO,
  CARD_HEIGHT,
  CARD_WIDTH,
  CONDENSED,
  fontOf,
  lettersOf,
} from './card-text'
import { StarShape } from './icons'
import {
  MARK_MIDDLE,
  MARK_SHADE,
  MARK_STEM,
  MARK_TOP,
  WORDMARK_LETTERS,
} from './logo'

// The pieces of a drawn card (#1994, map #1993): the 1200×630 frame of a link preview, a line of text in the app's
// type roles, a poster with its spine and the Finder brand. The server turns the SVG into a JPEG
// (`platform/card-image.ts`); Storybook draws it as it is. The colours are the tokens as `var(--color-*)`: the
// browser reads them from `tokens.css`, the server writes the values in, the dark room's for a link preview. No CSS
// class: resvg reads none.

/** DESIGN.md's roles: display condensed 800 tracked in, titles 650,
 * words 500, the overline 650 tracked out. */
const ROLES = {
  display: { family: CONDENSED, weight: 800, tracking: -0.01 },
  title: { family: ARCHIVO, weight: 650, tracking: 0 },
  body: { family: ARCHIVO, weight: 500, tracking: 0 },
  overline: { family: ARCHIVO, weight: 650, tracking: 0.08 },
} as const

/** One line of a card, in the app's type roles. */
export function CardLine({
  x,
  y,
  role,
  size,
  children,
  fill = 'var(--color-fg)',
  anchor,
}: {
  x: number
  y: number
  role: keyof typeof ROLES
  size: number
  children: ReactNode
  fill?: string
  anchor?: 'start' | 'middle' | 'end'
}) {
  const type = ROLES[role]
  return (
    <text
      x={x}
      y={y}
      {...fontOf(type.family)}
      fontWeight={type.weight}
      fontSize={size}
      letterSpacing={type.tracking * size}
      fill={fill}
      textAnchor={anchor}
    >
      {children}
    </text>
  )
}

/** A Nota on a card: the star in the velvet, then its line ("4,5"). */
export function CardStars({
  x,
  y,
  role,
  size,
  fill,
  children,
}: {
  x: number
  /** The line's baseline. */
  y: number
  role: keyof typeof ROLES
  size: number
  fill?: string
  children: ReactNode
}) {
  const scale = size / 18
  return (
    <>
      {/* The drawing starts 3 in and ends 19,6 down of its box of 24. */}
      <g
        transform={`translate(${x - 3 * scale} ${y - 18.6 * scale}) scale(${scale})`}
        fill="var(--color-brand-ink)"
      >
        <StarShape />
      </g>
      <CardLine x={x + size * 1.2} y={y} role={role} size={size} fill={fill}>
        {children}
      </CardLine>
    </>
  )
}

/** A poster over its spine: the spine, with the title's initial, is what
 * shows when there is no poster or it does not come. */
export function CardPoster({
  title,
  poster,
  x,
  y,
  width,
  height,
}: {
  title: string
  /** TMDB's image, or null. */
  poster: string | null
  x: number
  y: number
  width: number
  height: number
}) {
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
        {...fontOf(CONDENSED)}
        fontWeight={800}
        fontSize={width / 3}
        fill="var(--color-fg-2)"
      >
        {lettersOf(title)[0]?.toLocaleUpperCase('pt-BR')}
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

/** The F in its velvet, in a 16 by 16 box. */
function Mark() {
  return (
    <>
      <path fill="var(--color-logo-front)" d={MARK_STEM} />
      <path fill="var(--color-logo-shade)" fillOpacity=".35" d={MARK_SHADE} />
      <path fill="var(--color-logo-fold)" d={MARK_TOP + MARK_MIDDLE} />
    </>
  )
}

/** The Finder wordmark, `height` pixels high, from (x, y). */
function CardBrand({ x, y, height }: { x: number; y: number; height: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${height / 112})`}>
      <g transform="translate(-14 9) scale(6)">
        <Mark />
      </g>
      <path fill="var(--color-fg)" transform="scale(.1)" d={WORDMARK_LETTERS} />
    </g>
  )
}

/** The F alone, `size` pixels square, from (x, y). */
export function CardMark({
  x,
  y,
  size,
}: {
  x: number
  y: number
  size: number
}) {
  return (
    <g transform={`translate(${x} ${y}) scale(${size / 16})`}>
      <Mark />
    </g>
  )
}

/** A link preview: the dark room at 1200×630, the velvet seat's edge on
 * top and the wordmark at the bottom left, under what the card says.
 * `label` is what a screen reader hears; the drawing itself is hidden. */
export function LinkCard({
  label,
  children,
}: {
  label: string
  children: ReactNode
}) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={CARD_WIDTH}
      height={CARD_HEIGHT}
      viewBox={`0 0 ${CARD_WIDTH} ${CARD_HEIGHT}`}
      role="img"
      aria-label={label}
      // The room with the lights down, as the JPEG: a light page around
      // it does not light the card.
      data-theme="dark"
      className="h-auto max-w-full"
    >
      <rect
        width={CARD_WIDTH}
        height={CARD_HEIGHT}
        fill="var(--color-canvas)"
      />
      <rect width={CARD_WIDTH} height={12} fill="var(--color-brand)" />
      <g aria-hidden="true">
        {children}
        <CardBrand x={64} y={CARD_HEIGHT - 92} height={48} />
      </g>
    </svg>
  )
}
