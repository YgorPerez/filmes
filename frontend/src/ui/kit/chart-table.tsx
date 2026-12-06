// What a chart draws, as a table a screen reader reads (#611): the drawing
// itself is `aria-hidden`, so every value it shows is a cell here. Hidden
// from the eye unless `visible`.

import { formatNumber } from './format-number'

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
