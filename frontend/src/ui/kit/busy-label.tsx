import type { ReactNode } from 'react'
import { PendingLine } from './pending-line'

// A button's words while its post is on the way (#1237): the label keeps
// its room, hidden, and a pulsing line sits over it, so the button keeps its
// size and the row around it does not move. The waiting words ("Salvando…")
// are the button's name for the screen reader alone, never on screen.

export function BusyLabel({
  busy,
  label,
  pending,
}: {
  busy: boolean
  /** The button's words. */
  label: ReactNode
  /** What it waits for, for the reader. */
  pending: string
}) {
  if (!busy) return <>{label}</>
  return (
    <span className="inline-grid place-items-center">
      <span aria-hidden="true" className="invisible col-start-1 row-start-1">
        {label}
      </span>
      <span className="col-start-1 row-start-1 flex w-full justify-center">
        <PendingLine label={pending} width="70%" />
      </span>
    </span>
  )
}
