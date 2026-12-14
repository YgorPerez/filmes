import { Columns } from './columns'

// How her Notas spread from 1 to 10 (#611): ten columns, one per Nota.

/** The table's headers. */
const HEAD = ['Nota', 'Filmes'] as const

export function Histogram({
  caption,
  counts,
}: {
  caption: string
  /** How many films got each Nota: index 0 is Nota 1, index 9 is Nota 10. */
  counts: readonly number[]
}) {
  return (
    <Columns
      caption={caption}
      head={HEAD}
      items={Array.from({ length: 10 }, (_, index) => ({
        label: String(index + 1),
        value: counts[index] ?? 0,
      }))}
    />
  )
}
