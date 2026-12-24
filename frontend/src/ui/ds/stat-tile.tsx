import { formatNumber } from './nota'
import type { ReactNode } from 'react'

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
      <table className="text-caption text-fg [&_td]:px-2 [&_th]:px-2">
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
