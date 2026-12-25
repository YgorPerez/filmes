import type { CSSProperties, PointerEvent } from 'react'
import { MONTHS } from '@filmes/finder/dates'
import type { StatsTrend } from '@filmes/finder/stats-trend'
import { formatNumber } from './nota'

// The line of each month in the Estatísticas (#3494, spec #3469, D18): a file of its own, loaded when the line comes on
// screen. The first line is whole and the second dashed, so neither needs its colour; the month she is on is velvet. She
// changes it by touching the line, or by the slider under it, which is the keyboard's and the screen reader's too: it
// says the month and its numbers. The table beside it has them all.

/** Half the slider's thumb: a month stands over where the thumb stops. */
const INSET = 11
/** How many months say their name under the line, at most. */
const NAMED = 5
/** The drawing is so tall, and as wide as its months; it stretches. */
const TALL = 100

const PAINT = [
  { stroke: 'var(--color-fg)' },
  { stroke: 'var(--color-fg-2)', strokeDasharray: '6 4' },
] as const
const paintOf = (i: number) => PAINT[i % PAINT.length]

type Drawn = {
  trend: StatsTrend
  /** The place of the month whose numbers are said. */
  at: number
}

export default function TrendLine({
  trend,
  name,
  at,
  onChoose,
}: Drawn & { name: string; onChoose: (at: number) => void }) {
  const last = trend.months.length - 1
  const said = trend.months[at]?.said
  const point = (event: PointerEvent<HTMLElement>) => {
    // The mouse only passing by chooses nothing.
    if (event.buttons === 0) return
    const { left, width } = event.currentTarget.getBoundingClientRect()
    const place = Math.round(((event.clientX - left) / width) * last)
    onChoose(Math.min(last, Math.max(0, place)))
  }
  return (
    <div className="flex min-w-0 flex-col font-ui">
      <div aria-hidden="true" className="flex flex-col gap-1.5">
        {/* Room for two lines: a month with more to say moves nothing. */}
        <p className="min-h-11 text-body-m font-bold text-fg">{said}</p>
        <Names lines={trend.lines} />
        <div
          className="relative h-36 cursor-pointer touch-pan-y"
          style={{ marginInline: INSET }}
          onPointerDown={point}
          onPointerMove={point}
        >
          <Drawing trend={trend} at={at} />
        </div>
      </div>
      <input
        type="range"
        min={0}
        max={last}
        value={at}
        aria-label={name}
        aria-valuetext={said}
        onChange={(event) => onChoose(Number(event.target.value))}
        className="panel-range min-h-control w-full cursor-pointer"
        style={{ '--fill-to': at / last } as CSSProperties}
      />
      <Under months={trend.months} />
    </div>
  )
}

const mostOf = (lines: StatsTrend['lines']) =>
  Math.max(...lines.flatMap(({ values }) => values))

/** The names of the lines, each beside a piece of its own, and what the top
 * of the drawing is worth. */
function Names({ lines }: Pick<StatsTrend, 'lines'>) {
  return (
    <div className="flex gap-x-4 text-caption text-fg-2">
      {lines.map(({ key, label }, i) => (
        <span key={key} className="flex items-center gap-1.5">
          <svg width={24} height={4}>
            <path d="M0 2h24" strokeWidth={2} {...paintOf(i)} />
          </svg>
          {label}
        </span>
      ))}
      <span className="flex-1 text-right tabular-nums">
        {formatNumber(mostOf(lines))}
      </span>
    </div>
  )
}

/** The lines, from zero to the tallest month. */
function Drawing({ trend: { lines, months }, at }: Drawn) {
  const last = months.length - 1
  const most = mostOf(lines)
  const heightOf = (value = 0) => TALL - (TALL * value) / most
  return (
    <svg
      viewBox={`0 0 ${last} ${TALL}`}
      preserveAspectRatio="none"
      className="tap-bar size-full"
      style={{ overflow: 'visible' }}
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <Stroke d={`M0 0H${last}`} stroke="var(--color-line)" />
      <Stroke d={`M0 ${TALL}H${last}`} stroke="var(--color-line-strong)" />
      <Stroke d={`M${at} 0V${TALL}`} stroke="var(--color-brand-ink)" />
      {lines.map(({ key, values }, i) => (
        <Stroke
          key={key}
          d={`M${values.map((value, x) => `${x} ${heightOf(value)}`).join('L')}`}
          strokeWidth={2}
          {...paintOf(i)}
        />
      ))}
      {/* A path of no length with round ends is a dot, however it stretches. */}
      {lines.map(({ key, values }) => (
        <Stroke
          key={key}
          d={`M${at} ${heightOf(values[at])}h0`}
          strokeWidth={9}
          stroke="var(--color-brand-ink)"
        />
      ))}
    </svg>
  )
}

/** A stroke as wide as it says, however the drawing stretches. */
function Stroke(props: {
  d: string
  stroke?: string
  strokeWidth?: number
  strokeDasharray?: string
}) {
  return <path vectorEffect="non-scaling-stroke" {...props} />
}

/** Some of the months, each under its place and none past the ends. */
function Under({ months }: Pick<StatsTrend, 'months'>) {
  const every = Math.ceil(months.length / NAMED)
  return (
    <div
      aria-hidden="true"
      className="relative text-caption text-fg-2"
      style={{ height: '1.5em', marginInline: INSET }}
    >
      {months.map(({ key }, i) => {
        if (i % every !== 0) return null
        const share = `${(100 * i) / (months.length - 1)}%`
        return (
          <span
            key={key}
            className="absolute"
            style={{ left: share, translate: `-${share}` }}
          >
            {MONTHS[Number(key.slice(5)) - 1]} {key.slice(0, 4)}
          </span>
        )
      })}
    </div>
  )
}
