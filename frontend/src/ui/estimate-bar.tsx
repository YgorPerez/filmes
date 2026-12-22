import { progressPercent } from '@filmes/finder/progress'

// `max-w-96`, never `max-w-sm`: while `tokens.css` has a `--spacing-sm`, that name is 8px (#2828).

export function EstimateBar({ estimate }: { estimate: string }) {
  const percent = progressPercent(estimate)
  return (
    <div
      role="progressbar"
      aria-label={estimate}
      aria-valuenow={percent}
      className="h-2 w-full max-w-96 overflow-hidden rounded-full bg-lifted"
    >
      <div
        className="h-full rounded-full bg-brand"
        style={{ width: percent + '%' }}
      />
    </div>
  )
}
