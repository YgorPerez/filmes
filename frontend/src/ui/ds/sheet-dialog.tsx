import { useId } from 'react'
import { SheetFrame } from '../shadcn/sheet-frame'
import { ShadcnSheet, SheetContent } from '../shadcn/sheet'
import { useDragClose, usePlacedModal } from './sheet-behaviour'
import type { SheetProps } from './sheet-props'

// The open sheet: `sheet.tsx`'s `Sheet` loads this module, with Base UI's
// Dialog under shadcn's Sheet, the first time a sheet opens or a button is
// pressed on a page that has one (#2747), so a page pays for it only when
// she reaches for it.

export default function SheetDialog({
  open,
  onClose,
  title,
  labelledBy,
  description,
  size = 'auto',
  dark = false,
  initialFocus,
  ...panel
}: SheetProps) {
  const heading = useId()
  const describing = useId()
  const { ref, place } = usePlacedModal(open, initialFocus)
  const drag = useDragClose(ref, onClose)
  return (
    <ShadcnSheet open={open} onClose={onClose}>
      <SheetContent
        ref={place}
        onCancel={onClose}
        // Focusable from the script, never by Tab.
        tabIndex={-1}
        aria-labelledby={title === undefined ? labelledBy : heading}
        aria-describedby={description === undefined ? undefined : describing}
        size={size}
        data-theme={dark ? 'dark' : undefined}
      >
        <SheetFrame
          {...panel}
          title={title}
          description={description}
          heading={heading}
          describing={describing}
          size={size}
          onClose={onClose}
          drag={drag}
        />
      </SheetContent>
    </ShadcnSheet>
  )
}
