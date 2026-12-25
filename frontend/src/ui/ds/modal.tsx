import type { ReactNode, RefObject } from 'react'
import type { ModalLook } from '../shadcn/sheet'
import { onDemand, useOnceOpen } from './on-demand'

// The modal (#2870): what must be answered or left before the page goes on, where a sheet would say "more of this
// page". It is the sheet's own popup (`shadcn/sheet.tsx`, on Base UI's Dialog and the native modal `<dialog>`), so the
// focus stays in it and goes back to what opened it, and Esc, the phone's Back and a press outside close it, as a cancel
// that answers nothing (#2907); it does not slide. `confirm` asks before something that has no way back (Excluir Sessão), `question` is
// the small one over the votes, `reading` is a column to read over the page, and `cover` takes the whole screen (the
// QR code). It loads as the sheet does: when it first opens, or at the first press of a button. A module that is lazy
// already imports `modal-dialog.tsx` itself.

export type ModalProps = {
  open: boolean
  /** Esc, Back and a press outside. */
  onClose: () => void
  look: ModalLook
  /** Its name; or `labelledBy`, the id of its heading. */
  label?: string
  labelledBy?: string
  describedBy?: string
  /** Takes the focus as it opens; the modal itself without it. */
  initialFocus?: RefObject<HTMLElement | null>
  children: ReactNode
}

const dialog = onDemand(async () => (await import('./modal-dialog')).default)

export function Modal(props: ModalProps) {
  const drawn = useOnceOpen(dialog, props.open)
  if (drawn === null) return null
  return dialog.draw(drawn === 'now', props, null)
}
