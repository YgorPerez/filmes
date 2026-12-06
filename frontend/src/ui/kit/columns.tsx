import { ChartTable } from './chart-table'
import { formatNumber } from './format-number'

// Columns (#611): one per period ("Filmes por mês", "por semana"), its
// height its share of the tallest, the number over it and the label under.
// Each column has a fixed width: 52 weeks scroll sideways on a 360px phone
// rather than shrink. The drawing is for the eye; the table says it all.

export interface ColumnItem {
  readonly label: string
  readonly value: number
}

/** A column's slot, its bar, and the drawing's rows, in px. */
const SLOT = 28
const BAR = 20
const PLOT = 112
const TOP = 16
const BOTTOM = 18

function Column({
  item,
  index,
  max,
}: {
  item: ColumnItem
  index: number
  max: number
}) {
  const height = max > 0 ? (item.value / max) * PLOT : 0
  const x = index * SLOT + (SLOT - BAR) / 2
  const centre = index * SLOT + SLOT / 2
  return (
    <g>
      <rect
        className="fill-stamp"
        height={height}
        rx="2"
        width={BAR}
        x={x}
        y={TOP + PLOT - height}
      />
      {item.value > 0 ? (
        <text
          className="fill-ink text-tab tabular-nums"
          textAnchor="middle"
          x={centre}
          y={TOP + PLOT - height - 4}
        >
          {formatNumber(item.value)}
        </text>
      ) : null}
      <text
        className="fill-ink-2 text-tab"
        textAnchor="middle"
        x={centre}
        y={TOP + PLOT + BOTTOM - 4}
      >
        {item.label}
      </text>
    </g>
  )
}

export function Columns({
  caption,
  head,
  items,
}: {
  caption: string
  /** The table's two headers: what a column is and what it counts. */
  head: readonly [string, string]
  items: readonly ColumnItem[]
}) {
  const max = Math.max(0, ...items.map((item) => item.value))
  const width = items.length * SLOT
  return (
    <figure className="m-0">
      {/* A keyboard scrolls it too (WCAG 2.1.1). */}
      <div
        aria-label={caption}
        className="overflow-x-auto"
        role="region"
        tabIndex={0}
      >
        <svg
          aria-hidden="true"
          focusable="false"
          height={TOP + PLOT + BOTTOM}
          viewBox={`0 0 ${width} ${TOP + PLOT + BOTTOM}`}
          width={width}
        >
          <line
            className="stroke-rule-strong"
            x1="0"
            x2={width}
            y1={TOP + PLOT + 0.5}
            y2={TOP + PLOT + 0.5}
          />
          {items.map((item, index) => (
            <Column key={index} item={item} index={index} max={max} />
          ))}
        </svg>
      </div>
      <ChartTable
        caption={caption}
        head={head}
        rows={items.map((item) => [item.label, item.value])}
      />
    </figure>
  )
}
