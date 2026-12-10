import { ChartTable } from './chart-table'
import { formatNumber } from './format-number'

// Columns (#611): one per period ("Filmes por mês", "por semana"), its
// height its share of the tallest, the number over it and the label under,
// under the chart's title. The columns share the full width of the page
// (#927): a few columns grow on the desktop, and each keeps a minimum width,
// so 52 weeks scroll sideways on a 360px phone rather than shrink. Boxes,
// not an SVG, so the text never scales with the width. The drawing is for
// the eye; the table says it all.

export interface ColumnItem {
  readonly label: string
  readonly value: number
}

/** A column's minimum slot and the plot's height, in px. */
const SLOT = 28
const PLOT = 128

function Column({ item, max }: { item: ColumnItem; max: number }) {
  const share = max > 0 ? item.value / max : 0
  return (
    <div className="flex min-w-0 flex-col items-center">
      <div
        className="flex w-full flex-col items-center justify-end border-b border-rule-strong"
        style={{ height: PLOT }}
      >
        {item.value > 0 ? (
          <span className="text-tab text-ink tabular-nums">
            {formatNumber(item.value)}
          </span>
        ) : null}
        <span
          className="block w-[70%] max-w-12 min-w-2 rounded-t-plate bg-stamp"
          style={{ height: `${share * (PLOT - 20)}px` }}
        />
      </div>
      <span className="pt-2xs text-tab text-ink-2">{item.label}</span>
    </div>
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
  return (
    <figure data-chart className="m-0 flex w-full flex-col gap-xs">
      {/* The title the eye reads; the table's caption is the one a screen
       * reader reads. */}
      <p aria-hidden="true" className="text-meta font-semibold text-ink">
        {caption}
      </p>
      {/* A keyboard scrolls it too (WCAG 2.1.1). */}
      <div
        aria-label={caption}
        className="scrollbar-pointer w-full overflow-x-auto"
        role="region"
        tabIndex={0}
      >
        <div
          aria-hidden="true"
          className="grid w-full"
          style={{
            gridTemplateColumns: `repeat(${items.length}, minmax(${SLOT}px, 1fr))`,
            minWidth: items.length * SLOT,
          }}
        >
          {items.map((item, index) => (
            <Column key={index} item={item} max={max} />
          ))}
        </div>
      </div>
      <ChartTable
        caption={caption}
        head={head}
        rows={items.map((item) => [item.label, item.value])}
      />
    </figure>
  )
}
