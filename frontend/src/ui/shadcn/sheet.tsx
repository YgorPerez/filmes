import { Dialog as SheetPrimitive } from '@base-ui/react/dialog'
import {
  useRef,
  useState,
  type ComponentProps,
  type MouseEvent,
  type Ref,
} from 'react'
import { cn } from './utils'

// shadcn's Sheet (#2747), from the CLI (`pnpm --filter frontend shadcn add
// sheet`), on Base UI's Dialog, redrawn for the room as `carousel.tsx` is.
// Base UI gives it its parts, its role and its open state. The popup is the browser's own modal `<dialog>`, portalled in
// place, not into the body: the top layer puts it over the player's own
// stacking, the theme of the screen around it (`data-theme`, the old
// colours' bridge) reaches it, the `::backdrop` is the dimmed room, and the
// phone's Back closes it as Esc does, through the dialog's `cancel`, which
// Base UI never sees. The look and the sizes are `ds/sheet.tsx`'s.
// `ModalContent` is the same popup without the sheet's moves, for a
// question or a page over the page (`ds/modal.tsx`, #2870).

export type SheetSize = 'page' | 'auto' | 'tall' | 'full' | 'center'

/** The dialog's own place and size, by `size`. */
const PLACE: Record<SheetSize, string> = {
  page: 'm-0 h-dvh max-h-none w-full max-w-none',
  auto: 'mx-auto mt-auto mb-0 max-h-[85dvh] w-full max-w-[560px] rounded-t-lg min-[900px]:my-auto min-[900px]:rounded-lg',
  tall: 'mx-auto mt-auto mb-0 h-[85dvh] max-h-none w-full max-w-none rounded-t-lg min-[900px]:m-0 min-[900px]:ml-auto min-[900px]:h-dvh min-[900px]:w-[440px] min-[900px]:rounded-none min-[900px]:border-l min-[900px]:border-line',
  full: 'm-0 h-dvh max-h-none w-full max-w-none min-[900px]:ml-auto min-[900px]:w-[440px] min-[900px]:border-l min-[900px]:border-line',
  center:
    'mx-auto mt-auto mb-0 h-[85dvh] max-h-none w-full max-w-none rounded-t-lg min-[900px]:my-auto min-[900px]:h-[min(85dvh,720px)] min-[900px]:w-[640px] min-[900px]:rounded-lg',
}

function ShadcnSheet({
  onClose,
  ...props
}: Omit<SheetPrimitive.Root.Props, 'onOpenChange'> & {
  onClose: () => void
}) {
  return (
    <SheetPrimitive.Root
      data-slot="sheet"
      // The native modal `<dialog>` is the modal: it makes the page behind
      // inert and keeps the focus in. Base UI's own would hide the page
      // from the reader with the sheet in it, since the sheet stays there.
      modal={false}
      // Pointer and focus dismissal stay with the sheet: a tap on the
      // dimmed room closes it (`SheetContent`), and the focus leaving it
      // for a toast does not.
      disablePointerDismissal
      // Esc is the dialog's own `cancel`, like the phone's Back: Base UI
      // lets it through to the dialog, so the sheet closes once.
      onOpenChange={(open, details) => {
        if (open) return
        if (details.reason === 'escape-key') details.cancel()
        else onClose()
      }}
      {...props}
    />
  )
}

type ModalPopupProps = Omit<
  SheetPrimitive.Popup.Props,
  'ref' | 'render' | 'className'
> & {
  ref: Ref<HTMLDialogElement>
  onCancel: () => void
}

/** The modal `<dialog>`, kept in the page while closed, so what it holds
 * keeps its state; `showModal` opens it. It comes a render after the host
 * it is portalled into: `ref` says when. */
function ModalPopup({
  ref,
  onCancel,
  ...props
}: ModalPopupProps & { className: string }) {
  // An element, not a ref: the portal waits for it (`null`), where a ref
  // still empty when the portal looks would send it to the body.
  const [host, setHost] = useState<HTMLDivElement | null>(null)
  return (
    <div ref={setHost} data-slot="sheet-host" className="contents">
      <SheetPrimitive.Portal
        keepMounted
        container={host}
        // No box of its own: a closed sheet takes no gap in a flex column.
        className="contents"
      >
        <SheetPrimitive.Popup
          // The `<dialog>` is the popup: Base UI's ref and props go on it.
          ref={ref as unknown as Ref<HTMLDivElement>}
          render={(popup) => (
            <dialog
              {...popup}
              // Esc and the phone's Back: the parent decides, so the sheet
              // stays controlled. One modal closes at a time: the one
              // under it does not hear of it.
              onCancel={(event) => {
                event.preventDefault()
                event.stopPropagation()
                onCancel()
              }}
            />
          )}
          // `useModal` gives the focus and takes it back, as it always did.
          initialFocus={false}
          finalFocus={false}
          {...props}
        />
      </SheetPrimitive.Portal>
    </div>
  )
}

/** The sheet's dialog. A tap on the dimmed room (the dialog itself,
 * outside its panel) closes it. */
function SheetContent({
  onCancel,
  size,
  bridge,
  ...props
}: ModalPopupProps & {
  size: SheetSize
  /** Inside, the old pieces' colour names read as the room's
   * (`ds/bridge.css`). */
  bridge: boolean
}) {
  return (
    <ModalPopup
      data-slot="sheet-content"
      data-size={size}
      className={cn(
        'ds-sheet overflow-clip bg-raised p-0 font-ui text-fg focus-visible:outline-none',
        bridge && 'ds-bridge',
        PLACE[size],
      )}
      onCancel={onCancel}
      onClick={(event) => {
        if (event.target === event.currentTarget) onCancel()
      }}
      {...props}
    />
  )
}

export type ModalLook = 'confirm' | 'question' | 'reading' | 'cover'

/** What each modal looks like and where it sits. */
const LOOK: Record<ModalLook, string> = {
  confirm:
    'fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-[460px] rounded-md border border-line bg-raised p-xl backdrop:bg-black/50',
  question:
    'fixed inset-0 m-auto w-[min(90vw,24rem)] rounded-md border border-line bg-raised p-lg text-center backdrop:bg-black/50',
  reading:
    'm-auto max-h-dvh w-full max-w-[720px] overflow-auto rounded-lg bg-raised p-xl backdrop:bg-raised',
  cover:
    'fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none place-items-center bg-canvas p-lg backdrop:bg-canvas open:grid',
}

/** Whether a press fell outside the modal: past the edges of its box, or,
 * in the one that takes the whole screen, around what it holds. Its padding
 * is inside. */
function pressedOutside(event: MouseEvent<HTMLElement>, look: ModalLook) {
  const { target, currentTarget: dialog, clientX: x, clientY: y } = event
  if (target !== dialog) return false
  if (look === 'cover') return true
  const { left, right, top, bottom } = dialog.getBoundingClientRect()
  return x < left || x > right || y < top || y > bottom
}

/** A modal's dialog, still where it is as it opens. A press that starts and
 * ends outside it cancels, as Esc and Back do (#2907): one that comes from
 * inside is a selection dragged too far. */
function ModalContent({
  look,
  ...props
}: ModalPopupProps & { look: ModalLook }) {
  const began = useRef(false)
  const { onCancel } = props
  return (
    <ModalPopup
      data-slot="modal-content"
      className={cn('text-fg focus-visible:outline-none', LOOK[look])}
      onPointerDown={(event) => {
        began.current = pressedOutside(event, look)
      }}
      onClick={(event) => {
        if (began.current && pressedOutside(event, look)) onCancel()
        began.current = false
      }}
      {...props}
    />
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

export { ModalContent, ShadcnSheet, SheetContent, SheetFooter }
