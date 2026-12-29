import type { ComponentProps, ReactNode } from 'react'
import type { SheetSize } from './sheet'
import { cn } from './utils'
import { SheetHeader } from '../ds/sheet-header'
import type { useDragClose } from '../ds/sheet-behaviour'
import type { SheetProps } from '../ds/sheet-props'

// Shared by the Base UI sheet and the native card dialog. Keep the card's
// first press independent of the other overlays.
/** The dialog's own place and size, by `size`. */
const PLACE: Record<SheetSize, string> = {
  page: 'm-0 h-dvh max-h-none w-full max-w-none',
  auto: 'mx-auto mt-auto mb-0 max-h-[85dvh] w-full max-w-[560px] rounded-t-lg min-[900px]:my-auto min-[900px]:rounded-lg',
  tall: 'mx-auto mt-auto mb-0 h-[85dvh] max-h-none w-full max-w-none rounded-t-lg min-[900px]:m-0 min-[900px]:ml-auto min-[900px]:h-dvh min-[900px]:w-[440px] min-[900px]:rounded-none min-[900px]:border-l min-[900px]:border-line',
  full: 'm-0 h-dvh max-h-none w-full max-w-none min-[900px]:ml-auto min-[900px]:w-[440px] min-[900px]:border-l min-[900px]:border-line',
  center:
    'mx-auto mt-auto mb-0 h-[85dvh] max-h-none w-full max-w-none rounded-t-lg min-[900px]:my-auto min-[900px]:h-[min(85dvh,720px)] min-[900px]:w-[640px] min-[900px]:rounded-lg',
}

export const sheetClass = (size: SheetSize) =>
  cn(
    'ds-sheet overflow-clip bg-raised p-0 font-ui text-fg focus-visible:outline-none',
    PLACE[size],
  )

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
    <div className={cn('flex flex-col', HEIGHT[size])}>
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
      {panel.footer && <SheetFooter>{panel.footer}</SheetFooter>}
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

function SheetFooter({ className, ...props }: ComponentProps<'footer'>) {
  return (
    <footer
      data-slot="sheet-footer"
      className={cn(
        'shrink-0 border-t border-line bg-raised px-4 pt-3 pb-sheet-foot',
        className,
      )}
      {...props}
    />
  )
}
