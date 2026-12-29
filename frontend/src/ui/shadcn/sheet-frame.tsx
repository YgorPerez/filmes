import type { ReactNode } from 'react'
import type { SheetSize } from './sheet'
import { SheetHeader } from '../ds/sheet-header'
import type { useDragClose } from '../ds/sheet-behaviour'
import type { SheetProps } from '../ds/sheet-props'

/** The panel's height, under the dialog's. */
const HEIGHT: Record<SheetSize, string> = {
  page: 'h-dvh',
  auto: 'max-h-[85dvh]',
  tall: 'h-[85dvh] min-[900px]:h-dvh',
  full: 'h-dvh',
  center: 'h-[85dvh] min-[900px]:h-[min(85dvh,720px)]',
}

export function SheetFrame({
  size = 'auto',
  heading,
  describing,
  title,
  description,
  onClose,
  drag,
  ...panel
}: Omit<SheetProps, 'open'> & {
  heading: string
  describing?: string
  drag: ReturnType<typeof useDragClose>
}) {
  return (
    <div className={`flex flex-col ${HEIGHT[size]}`}>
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
        className="min-h-0 flex-1 overflow-y-auto [--page-top:0px] overscroll-contain px-4 py-4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink"
      >
        {description !== undefined && (
          <p id={describing} className="mb-5 text-body-m text-pretty text-fg-2">
            {description}
          </p>
        )}
        {panel.children}
      </div>
      {panel.footer && (
        <footer
          data-slot="sheet-footer"
          className="shrink-0 border-t border-line bg-raised px-4 pt-3 pb-sheet-foot"
        >
          {panel.footer}
        </footer>
      )}
    </div>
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
