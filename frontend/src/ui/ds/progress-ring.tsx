import type { ReactNode } from 'react'
import { cx } from './cx'

/** The least of the ring one title fills: 1 of 1.654 is still something. */
const LEAST = 0.02

const RADIUS = 21
const STROKE = 5

/** How much of a list is done, as a ring around the count (#3194). The number says it too, so the ring is only for the
 * eye; it fills as it appears, and stands still with reduced motion. */
export function ProgressRing({
  share,
  children,
  className,
}: {
  /** 0 to 1. */
  share: number
  /** The count, inside. */
  children: ReactNode
  /** Its size: 56px unless said. */
  className?: string
}) {
  const drawn = share <= 0 ? 0 : Math.min(1, Math.max(LEAST, share))
  return (
    <span
      className={cx(
        'relative inline-flex size-14 shrink-0 items-center justify-center font-ui text-control-s text-fg tabular-nums',
        className,
      )}
    >
      <svg
        viewBox="0 0 48 48"
        aria-hidden="true"
        className="absolute inset-0 size-full -rotate-90"
        fill="none"
        strokeWidth={STROKE}
      >
        <circle cx="24" cy="24" r={RADIUS} className="stroke-line" />
        {drawn > 0 && (
          <circle
            cx="24"
            cy="24"
            r={RADIUS}
            pathLength={1}
            strokeDasharray={`${drawn} 1`}
            className="progress-ring stroke-brand-ink"
          />
        )}
      </svg>
      <span className="relative">{children}</span>
    </span>
  )
}
