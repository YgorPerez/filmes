import { ModalContent, ShadcnSheet } from '../shadcn/sheet'
import type { ModalProps } from './modal'
import { usePlacedModal } from './sheet-behaviour'

// The open modal: `modal.tsx` loads this module the first time one opens.

export default function ModalDialog({
  open,
  onClose,
  look,
  label,
  labelledBy,
  describedBy,
  initialFocus,
  children,
}: ModalProps) {
  const { place } = usePlacedModal(open, initialFocus)
  return (
    <ShadcnSheet open={open} onClose={onClose}>
      <ModalContent
        ref={place}
        onCancel={onClose}
        look={look}
        // Focusable from the script, never by Tab.
        tabIndex={-1}
        aria-label={label}
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
        // Over the votes, dark in both themes, and its keys are its own:
        // the deck under it votes by the arrows.
        data-theme={look === 'question' ? 'dark' : undefined}
        onKeyDown={
          look === 'question' ? (event) => event.stopPropagation() : undefined
        }
      >
        {children}
      </ModalContent>
    </ShadcnSheet>
  )
}
