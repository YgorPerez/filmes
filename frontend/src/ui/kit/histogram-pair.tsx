import { ChartTable } from './chart-table'
import { Avatar } from './person'

// How two Pessoas' Notas spread from 1 to 10, side by side (#622): one
// slot per Nota with a column for each, in her colour, its height the
// share of her Notas that got it, so a Pessoa with ten times the Notas
// does not drown the other. The legend gives each one's initial; the
// table says every share.

export interface HistogramSeries {
  readonly person: {
    readonly color: number
    readonly initial: string
    readonly name: string
  }
  /** How many films got each Nota: index 0 is Nota 1, index 9 is Nota 10. */
  readonly counts: readonly number[]
}

// One class per person colour, written out so Tailwind finds them.
const FILL = [
  'fill-person-1',
  'fill-person-2',
  'fill-person-3',
  'fill-person-4',
  'fill-person-5',
  'fill-person-6',
]

/** A slot per Nota, each column, and the drawing's rows, in px. */
const SLOT = 30
const BAR = 11
const PLOT = 112
const TOP = 8
const BOTTOM = 18
const WIDTH = 10 * SLOT

/** Her share of Notas on each of 1 to 10, 0 to 1. */
const sharesOf = (counts: readonly number[]) => {
  const total = counts.reduce((sum, n) => sum + n, 0)
  return Array.from({ length: 10 }, (_, index) =>
    total > 0 ? (counts[index] ?? 0) / total : 0,
  )
}

const percent = (share: number) => `${Math.round(share * 100)}%`

export function HistogramPair({
  caption,
  series,
}: {
  caption: string
  /** The two Pessoas, in the order of the page. */
  series: readonly [HistogramSeries, HistogramSeries]
}) {
  const shares = series.map((s) => sharesOf(s.counts))
  const max = Math.max(0, ...shares.flat())
  return (
    <figure className="m-0 flex flex-col gap-sm">
      <ul className="flex flex-wrap gap-md text-meta text-ink-2">
        {series.map(({ person }) => (
          <li key={person.name} className="flex items-center gap-2xs">
            <Avatar person={person} />
            {person.name}
          </li>
        ))}
      </ul>
      <svg
        aria-hidden="true"
        className="max-w-full"
        focusable="false"
        height={TOP + PLOT + BOTTOM}
        viewBox={`0 0 ${WIDTH} ${TOP + PLOT + BOTTOM}`}
        width={WIDTH}
      >
        <line
          className="stroke-rule-strong"
          x1="0"
          x2={WIDTH}
          y1={TOP + PLOT + 0.5}
          y2={TOP + PLOT + 0.5}
        />
        {Array.from({ length: 10 }, (_, index) => (
          <g key={index}>
            {series.map(({ person }, side) => {
              const height =
                max > 0 ? ((shares[side]?.[index] ?? 0) / max) * PLOT : 0
              return (
                <rect
                  key={person.name}
                  className={FILL[(person.color - 1) % FILL.length]}
                  height={height}
                  rx="2"
                  width={BAR}
                  x={index * SLOT + (SLOT - 2 * BAR) / 2 + side * BAR}
                  y={TOP + PLOT - height}
                />
              )
            })}
            <text
              className="fill-ink-2 text-tab"
              textAnchor="middle"
              x={index * SLOT + SLOT / 2}
              y={TOP + PLOT + BOTTOM - 4}
            >
              {index + 1}
            </text>
          </g>
        ))}
      </svg>
      <ChartTable
        caption={caption}
        head={['Nota', ...series.map((s) => s.person.name)]}
        rows={Array.from({ length: 10 }, (_, index) => [
          String(index + 1),
          ...shares.map((s) => percent(s[index] ?? 0)),
        ])}
      />
    </figure>
  )
}
