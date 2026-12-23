import { progressPercent } from '@filmes/finder/progress'

/** `thin`: the hairline of the player's loading screen. */
export function EstimateBar({
  estimate,
  thin = false,
}: {
  estimate: string
  thin?: boolean
}) {
  const percent = progressPercent(estimate)
  return (
    <div
      role="progressbar"
      aria-label={estimate}
      aria-valuenow={percent}
      className={
        (thin ? 'h-1' : 'h-2') +
        ' w-full max-w-96 overflow-hidden rounded-full bg-lifted'
      }
    >
      <div
        className="h-full rounded-full bg-brand"
        style={{ width: percent + '%' }}
      />
    </div>
  )
}
