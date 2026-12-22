import { Dialog as SheetPrimitive } from '@base-ui/react/dialog'
import { useRef, type ComponentProps, type Ref } from 'react'
import { cn } from './utils'

// shadcn's Sheet (#2747), from the CLI (`pnpm --filter frontend shadcn add
// sheet`), on Base UI's Dialog, redrawn for the room as `carousel.tsx` is.
// Base UI keeps the focus in the sheet, names it and counts the sheets open
// over it. The popup is the browser's own modal `<dialog>`, portalled in
// place, not into the body: the top layer puts it over the player's own
// stacking, the theme of the screen around it (`data-theme`, the old
// colours' bridge) reaches it, the `::backdrop` is the dimmed room, and the
// phone's Back closes it as Esc does, through the dialog's `cancel`, which
// Base UI never sees. The look and the sizes are `ds/sheet.tsx`'s.

function Sheet({
  onClose,
  ...props
}: Omit<SheetPrimitive.Root.Props, 'onOpenChange'> & {
  onClose: () => void
}) {
  return (
    <SheetPrimitive.Root
      data-slot="sheet"
      // Esc reaches the dialog as its `cancel` too: the sheet closes once.
      onOpenChange={(open, details) => {
        if (!open && details.reason !== 'escape-key') onClose()
      }}
      {...props}
    />
  )
}

/** The `<dialog>` of the sheet, kept in the page while closed, so what it
 * holds keeps its state; `showModal` opens it. It comes a render after the
 * host it is portalled into: `ref` says when. A tap on the dimmed room (the
 * dialog itself, outside its panel) closes it. */
function SheetContent({
  ref,
  onCancel,
  ...props
}: Omit<SheetPrimitive.Popup.Props, 'ref' | 'render'> & {
  ref: Ref<HTMLDialogElement>
  onCancel: () => void
}) {
  const host = useRef<HTMLDivElement>(null)
  return (
    <div ref={host} data-slot="sheet-host" className="contents">
      <SheetPrimitive.Portal keepMounted container={host}>
        <SheetPrimitive.Popup
          data-slot="sheet-content"
          // `useModal` gives the focus and takes it back, as it always did.
          initialFocus={false}
          finalFocus={false}
          render={
            <dialog
              ref={ref}
              // Esc and the phone's Back: the parent decides, so the sheet
              // stays controlled.
              onCancel={(event) => {
                event.preventDefault()
                onCancel()
              }}
              onClick={(event) => {
                if (event.target === event.currentTarget) onCancel()
              }}
            />
          }
          {...props}
        />
      </SheetPrimitive.Portal>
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

export { Sheet, SheetContent, SheetFooter }
