import type { ReactNode } from 'react'
import { cx } from './cx'
import { COLUMN, COLUMNS } from './page-title'

/** A page's sections in two halves from 900px (`COLUMNS`), one column in the
 * same order below. `className` gives another gap than the page's. */
export function Halves({
  className,
  left,
  right,
}: {
  className?: string
  left: ReactNode
  right: ReactNode
}) {
  return (
    <div className={cx(COLUMNS, className)}>
      <div className={cx(COLUMN, className)}>{left}</div>
      <div className={cx(COLUMN, className)}>{right}</div>
    </div>
  )
}
