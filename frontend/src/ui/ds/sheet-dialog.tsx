import { useId, useRef, useState, type ReactNode } from 'react'
import { cx } from './cx'
import { ShadcnSheet, SheetContent, SheetFooter } from '../shadcn/sheet'
import { useDragClose, useModal } from './sheet-behaviour'
import { SheetHeader } from './sheet-header'
import type { SheetProps } from './sheet'

// The open sheet: `sheet.tsx`'s `Sheet` loads this module, with Base UI's
// Dialog under shadcn's Sheet, the first time a sheet opens or a button is
// pressed on a page that has one (#2747), so a page pays for it only when
// she reaches for it.

import type { SheetSize } from '../shadcn/sheet'

/** The panel's height, under the dialog's. */
const HEIGHT: Record<SheetSize, string> = {
  page: 'h-dvh',
  auto: 'max-h-[85dvh]',
  tall: 'h-[85dvh] min-[900px]:h-dvh',
  full: 'h-dvh',
  center: 'h-[85dvh] min-[900px]:h-[min(85dvh,720px)]',
}

export default function SheetDialog({
  open,
  onClose,
  title,
  labelledBy,
  description,
  size = 'auto',
  dark = false,
  bridge = false,
  initialFocus,
  ...panel
}: SheetProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const heading = useId()
  const describing = useId()
  // The dialog comes a render after the sheet (`shadcn/sheet.tsx`).
  const [placed, setPlaced] = useState(false)
  useModal(ref, open && placed, initialFocus)
  const drag = useDragClose(ref, onClose)
  return (
    <ShadcnSheet open={open} onClose={onClose}>
      <SheetContent
        ref={(dialog) => {
          ref.current = dialog
          setPlaced(dialog !== null)
        }}
        onCancel={onClose}
        // Focusable from the script, never by Tab.
        tabIndex={-1}
        aria-labelledby={title === undefined ? labelledBy : heading}
        aria-describedby={description === undefined ? undefined : describing}
        size={size}
        bridge={bridge}
        data-theme={dark ? 'dark' : undefined}
      >
        <div className={cx('flex flex-col', HEIGHT[size])}>
          <SheetTop
            onClose={onClose}
            title={title}
            heading={heading}
            action={panel.action}
            drag={drag}
          />
          {/* Focusable, so a keyboard scrolls it even when nothing in it
              takes the focus. */}
          <div
            tabIndex={0}
            data-sheet-body=""
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink"
          >
            {description !== undefined && (
              <p
                id={describing}
                className="mb-5 text-body-m text-pretty text-fg-2"
              >
                {description}
              </p>
            )}
            {panel.children}
          </div>
          {panel.footer && <SheetFooter>{panel.footer}</SheetFooter>}
        </div>
      </SheetContent>
    </ShadcnSheet>
  )
}

/** The sheet's top, what a finger drags down: the handle (on a phone)
 * and the header, with the X, the title and the action. */
function SheetTop({
  onClose,
  title,
  heading,
  action,
  drag,
}: {
  onClose: () => void
  title: string | undefined
  heading: string
  action: ReactNode
  drag: ReturnType<typeof useDragClose>
}) {
  return (
    <div
      {...drag}
      className="shrink-0 touch-none border-b border-line select-none"
    >
      <SheetHeader
        onClose={onClose}
        title={title}
        heading={heading}
        action={action}
      />
    </div>
  )
}
