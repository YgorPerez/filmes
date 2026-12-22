import type { ReactNode } from 'react'
import { IconButton } from './button'

/** Every sheet's header (#1650): the handle on a phone, then the X at the
 * start, the title (on two lines at most) and one optional action. The
 * Sheet's own, and the rating strip's at the foot of Dar notas. */
export function SheetHeader({
  onClose,
  closeLabel = 'Fechar',
  title,
  heading,
  action,
}: {
  onClose: () => void
  closeLabel?: string
  /** Without it, an empty room keeps the action at the end. */
  title?: ReactNode
  /** The heading's id, the dialog's name. */
  heading: string
  action?: ReactNode
}) {
  return (
    <>
      <div
        aria-hidden="true"
        className="mx-auto mt-2 h-1 w-9 rounded-full bg-line-strong min-[900px]:hidden"
      />
      <header className="flex min-h-14 items-center gap-1 px-1 py-1">
        <IconButton
          className="size-12 shrink-0"
          icon="close"
          label={closeLabel}
          onClick={onClose}
        />
        {title === undefined ? (
          <span className="flex-1" />
        ) : (
          <h2
            id={heading}
            className="line-clamp-2 min-w-0 flex-1 text-title-m text-balance"
          >
            {title}
          </h2>
        )}
        {action}
      </header>
    </>
  )
}
