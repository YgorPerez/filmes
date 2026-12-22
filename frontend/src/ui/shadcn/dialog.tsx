import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'
import { cx } from '../ds/cx'

// shadcn's Dialog (#2717), on Base UI, as `button.tsx` is shadcn's Button: the pieces the CLI wrote (`pnpm dlx
// shadcn@latest add dialog`), redrawn for the room and cut to the ones a screen uses. `DialogContent` is the scrim and
// the panel in a portal; Base UI keeps the focus in it, gives it back to what had it before, locks the page's scroll
// and closes on Esc and on a press outside, each through `onOpenChange` with its reason, so the screen decides.
// The panel covers the whole screen (the phone's filters, spec #2709 D7); it fades in and out, and with reduced motion
// it just shows.

export const Dialog = DialogPrimitive.Root

/** The screen's name, in its header: on two lines at most, as a sheet's
 * (#1590). */
export function DialogTitle({
  className,
  ...props
}: DialogPrimitive.Title.Props) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cx(
        'line-clamp-2 min-w-0 flex-1 text-title-m text-balance',
        String(className ?? ''),
      )}
      {...props}
    />
  )
}

export function DialogContent({
  className,
  children,
  ...props
}: DialogPrimitive.Popup.Props) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Backdrop
        data-slot="dialog-overlay"
        className="fixed inset-0 z-50 bg-scrim transition-opacity duration-(--duration-state) data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-none"
      />
      <DialogPrimitive.Popup
        data-slot="dialog-content"
        className={cx(
          'fixed z-50 flex flex-col bg-raised font-ui text-fg outline-none transition-opacity duration-(--duration-state) data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-none',
          'inset-0 h-dvh w-full',
          String(className ?? ''),
        )}
        {...props}
      >
        {children}
      </DialogPrimitive.Popup>
    </DialogPrimitive.Portal>
  )
}
