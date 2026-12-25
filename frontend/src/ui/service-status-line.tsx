import type { ReactNode } from 'react'
import { cx } from './ds/cx'
import { SkeletonText } from './ds/skeleton'

// The line that says how a service answers for a saved key: the Casa's
// services (#2132) and the Chaves do Finder on Operações (#3448).

const STATUS_INK = {
  active: 'text-fg',
  refused: 'text-error',
  unreadable: 'text-error',
  unavailable: 'text-fg-2',
}

/** While the status is read, the slot shows its skeleton, never a spinner. */
export const ServiceStatusWaiting = () => <SkeletonText width="24ch" />

export function ServiceStatusLine({
  state,
  quiet = false,
  children,
}: {
  state: keyof typeof STATUS_INK
  /** A service that answers well reads as a detail of its row. */
  quiet?: boolean
  children: ReactNode
}) {
  return (
    <p
      data-service-status={state}
      className={cx(
        'text-caption',
        quiet && state === 'active' ? 'text-fg-2' : STATUS_INK[state],
      )}
    >
      {children}
    </p>
  )
}
