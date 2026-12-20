import { progressPercent } from '@filmes/finder/progress'

export function EstimateBar({ estimate }: { estimate: string }) {
  const percent = progressPercent(estimate)
  return (
    <div
      role="progressbar"
      aria-label={estimate}
      aria-valuenow={percent}
      className="h-2 w-full max-w-sm overflow-hidden rounded-full bg-lifted"
    >
      <div
        className="h-full rounded-full bg-brand"
        style={{ width: percent + '%' }}
      />
    </div>
  )
}
