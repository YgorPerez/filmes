import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'
import { useState } from 'react'
import { cx } from '../ds/cx'
import { sheetOf, themeOf } from '../ds/theme-of'

// shadcn's Dialog (#2717), on Base UI, as `button.tsx` is shadcn's Button: the pieces the CLI wrote (`pnpm dlx
// shadcn@latest add dialog`), redrawn for the room and cut to the ones a screen uses. `DialogContent` is the scrim and
// the panel in a portal; Base UI keeps the focus in it, gives it back to what had it before, locks the page's scroll
// and closes on Esc and on a press outside, each through `onOpenChange` with its reason, so the screen decides.
// The panel covers the whole screen on a phone and is a box in the middle from 900px (Filtros, #3176); it fades in and out, and with reduced motion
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
  // The portal leaves the screen: the panel takes its room along.
  const [theme, setTheme] = useState<string>()
  // Opened from a sheet, a modal `<dialog>` over the body, it goes in it.
  const [sheet, setSheet] = useState<HTMLElement>()
  return (
    <>
      <span
        hidden
        ref={(anchor) => {
          if (!anchor) return
          setTheme(themeOf(anchor))
          setSheet(sheetOf(anchor))
        }}
      />
      <DialogPrimitive.Portal container={sheet}>
        <DialogPrimitive.Backdrop
          data-slot="dialog-overlay"
          className="fixed inset-0 z-50 bg-scrim transition-opacity duration-(--duration-state) data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-none"
        />
        <DialogPrimitive.Popup
          data-slot="dialog-content"
          data-theme={theme}
          className={cx(
            'fixed z-50 flex flex-col bg-raised font-ui text-fg outline-none transition-opacity duration-(--duration-state) data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-none',
            // A sheet moves, so `fixed` is of its box there: it fills it.
            sheet
              ? 'inset-0 h-full w-full'
              : 'inset-0 h-dvh w-full min-[900px]:m-auto min-[900px]:h-[min(90dvh,860px)] min-[900px]:w-180 min-[900px]:overflow-hidden min-[900px]:rounded-lg',
            String(className ?? ''),
          )}
          {...props}
        >
          {children}
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </>
  )
}
