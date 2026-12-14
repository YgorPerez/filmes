import { formatNumber } from './format-number'

// A stat as a number and what it counts ("1.234 filmes", "86 horas"), for
// the top of a stats page (#611). The number is text: nothing to hide.

export function StatTile({
  value,
  label,
}: {
  /** A number is written in pt-BR; a text ("8,3", "12 dias") as it is. */
  value: number | string
  label: string
}) {
  return (
    <div className="flex min-w-0 flex-col gap-2xs rounded-card bg-surface p-md">
      <span className="font-display text-counter-title text-ink tabular-nums">
        {typeof value === 'number' ? formatNumber(value) : value}
      </span>
      <span className="text-meta text-ink-2">{label}</span>
    </div>
  )
}
