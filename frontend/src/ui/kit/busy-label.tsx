import { type ReactNode, useLayoutEffect, useRef } from 'react'
import { PendingLine } from './pending-line'

// A button's words while its post is on the way (#1237, #1285): the words
// stay on screen, a thin pulsing line runs under them, and the button says
// it is busy (`aria-busy`, which `base.css` dims when the button is not
// disabled already). The line sits in the label's own box, absolutely, so
// the button keeps its size and the row around it does not move. The
// waiting words ("Salvando…") are the button's name while it waits, for the
// screen reader alone: the words on screen are hidden from it then, so it
// hears what happens and not the action twice.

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
  const ref = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const button = ref.current?.closest('button, [role="button"]')
    if (!button) return
    if (busy) button.setAttribute('aria-busy', 'true')
    else button.removeAttribute('aria-busy')
  }, [busy])
  return (
    <span ref={ref} className="relative inline-block">
      <span aria-hidden={busy || undefined}>{label}</span>
      {busy ? (
        <span className="absolute inset-x-0 -bottom-1 flex justify-center leading-none">
          <PendingLine label={pending} width="100%" thin />
        </span>
      ) : null}
    </span>
  )
}
