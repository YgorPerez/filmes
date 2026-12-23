import { formatNumber } from './nota'
import { AppLink } from './button'
import { useState, type ReactNode } from 'react'
import { latestShare, useScrollToLatest } from './sheet-behaviour'

// A stat as a number and what it counts ("1.234 filmes", "86 horas"), for the top of a stats page (#611). The number
// is text: nothing to hide. The same box as a `Panel`, so the numbers and the panels around them are one material
// (#2828).

export function StatTile({
  value,
  label,
}: {
  /** A number is written in pt-BR; a text ("12 dias") or a `Stars` as it is. */
  value: ReactNode
  label: string
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-md border border-line bg-raised p-3 font-ui">
      <span className="text-title-l text-fg tabular-nums">
        {typeof value === 'number' ? formatNumber(value) : value}
      </span>
      <span className="text-caption text-fg-2">{label}</span>
    </div>
  )
}

// What a chart draws, as a table a screen reader reads (#611): the drawing itself is `aria-hidden`, so every value it
// shows is a cell here. Hidden from the eye unless `visible`.

/** A cell: a number is written in pt-BR, a text as it is. */
const cellText = (cell: string | number) =>
  typeof cell === 'number' ? formatNumber(cell) : cell

export function ChartTable({
  caption,
  head,
  rows,
  visible = false,
}: {
  caption: string
  /** The column headers; the first names what each row is. */
  head: readonly string[]
  /** One row per point; its first cell is the row's header. */
  rows: ReadonlyArray<ReadonlyArray<string | number>>
  visible?: boolean
}) {
  // `sr-only` goes on a box round the table: a table keeps its content's
  // width under it, and would push the page sideways.
  return (
    <div className={visible ? '' : 'sr-only'}>
      <table className="text-meta text-ink [&_td]:px-sm [&_th]:px-sm">
        <caption>{caption}</caption>
        <thead>
          <tr>
            {head.map((header) => (
              <th key={header} scope="col">
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(([first = '', ...rest]) => (
            <tr key={String(first)}>
              <th scope="row">{cellText(first)}</th>
              {rest.map((cell, column) => (
                <td key={head[column + 1] ?? column}>{cellText(cell)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// Columns (#611): one per period ("Filmes por mês", "por semana"), its height its share of the tallest, the number
// over it and the label under, under the chart's title. The columns share the full width of the page (#927): a few
// columns grow on the desktop, and each keeps a minimum width (`slot`), so 53 weeks scroll sideways on a phone rather
// than shrink, and open with the latest column in view (#1361). Boxes, not an SVG, so the text never scales with the
// width. The drawing is for the eye; the table says it all.

export interface ColumnItem {
  readonly label: string
  readonly value: number
  /** When present, the column opens these details below the plot. */
  readonly details?: ReactNode
  /** When present and the value is above 0, the column is a plain link
   * here (#1724). */
  readonly href?: string
  /** The link's accessible name; by default the table's head and the
   * column's label and value. */
  readonly name?: string
}

/** A column's default minimum slot and the plot's height, in px: 12 months
 * fit a 390px phone's card. */
const SLOT = 26
const PLOT = 128

function Column({ item, max }: { item: ColumnItem; max: number }) {
  const share = max > 0 ? item.value / max : 0
  return (
    <span className="flex min-w-0 flex-col items-center">
      <span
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
      </span>
      <span className="pt-2xs text-tab text-ink-2">{item.label}</span>
    </span>
  )
}

export function Columns({
  caption,
  head,
  items,
  slot = SLOT,
}: {
  caption: string
  /** The table's two headers: what a column is and what it counts. */
  head: readonly [string, string]
  items: readonly ColumnItem[]
  /** A column's minimum width, in px. */
  slot?: number
}) {
  const [open, setOpen] = useState<string | null>(null)
  const interactive = items.some(
    (item) => item.details !== undefined || item.href !== undefined,
  )
  const nameOf = (item: ColumnItem) =>
    `${head[0]} ${item.label}, ${head[1]} ${formatNumber(item.value)}`
  const max = Math.max(0, ...items.map((item) => item.value))
  const scroller = useScrollToLatest<HTMLDivElement>(
    latestShare(items.map((item) => item.value)),
  )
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
        ref={scroller}
        role="region"
        tabIndex={0}
      >
        <div
          aria-hidden={!interactive}
          className="grid w-full"
          style={{
            gridTemplateColumns: `repeat(${items.length}, minmax(${slot}px, 1fr))`,
            minWidth: items.length * slot,
          }}
        >
          {items.map((item) =>
            item.href !== undefined && item.value > 0 ? (
              <AppLink
                key={item.label}
                href={item.href}
                aria-label={item.name ?? nameOf(item)}
                className="underline underline-offset-2 hover:bg-surface-2 focus-visible:bg-surface-2"
              >
                <Column item={item} max={max} />
              </AppLink>
            ) : item.details === undefined ? (
              <Column key={item.label} item={item} max={max} />
            ) : (
              <button
                type="button"
                key={item.label}
                aria-expanded={open === item.label}
                aria-label={nameOf(item)}
                className="cursor-pointer underline underline-offset-2 aria-expanded:bg-surface-2"
                onClick={() => setOpen(open === item.label ? null : item.label)}
              >
                <Column item={item} max={max} />
              </button>
            ),
          )}
        </div>
      </div>
      {items.find((item) => item.label === open)?.details}
      <ChartTable
        caption={caption}
        head={head}
        rows={items.map((item) => [item.label, item.value])}
      />
    </figure>
  )
}
