import { useEffect, useId, useRef, type ReactNode, type RefObject } from 'react'
import { IconButton } from './button'
import { cx } from './cx'

// The sheet (#986): the one layer the design system has. On the phone it
// rises from the bottom: `auto` as tall as its content (a select's
// options, a confirmation), `full` over the whole screen (the filters).
// From 900px, `auto` sits in the middle and `full` is a panel on the right,
// so the results stay in view. It is a native modal `<dialog>`: the focus
// stays in it, Esc closes it, and the page behind does not scroll. The
// house lights go down behind it (the scrim fades in, `ds/tokens.css`).
//
// The header holds the close button, the title and one optional action
// (Limpar tudo); the body scrolls on its own; the footer stays at the foot,
// above the phone's safe area.

type SheetSize = 'auto' | 'full'

type SheetProps = {
  open: boolean
  onClose: () => void
  title: string
  /** One or two sentences under the header that say what the sheet is
   * for: the dialog's accessible description. */
  description?: string
  size?: SheetSize
  /** One action in the header, at the end (Limpar tudo). */
  action?: ReactNode
  footer?: ReactNode
  children: ReactNode
}

/** Opens the dialog as a modal while `open`, and closes it after. */
function useModal(ref: RefObject<HTMLDialogElement | null>, open: boolean) {
  useEffect(() => {
    const dialog = ref.current
    if (dialog === null) return
    if (open && !dialog.open) {
      dialog.showModal?.()
      // The sheet takes the focus, not its first button: a ring on Fechar
      // at every opening reads as a selection. The browser leaves it on
      // the opener when nothing inside asks for it (#1060).
      if (!dialog.contains(document.activeElement)) dialog.focus()
    }
    if (!open && dialog.open) dialog.close?.()
  }, [ref, open])
}

/** A tap on the dimmed room behind the sheet (the dialog itself, outside
 * its panel) closes it. */
function useBackdropClose(
  ref: RefObject<HTMLDialogElement | null>,
  onClose: () => void,
) {
  useEffect(() => {
    const dialog = ref.current
    if (dialog === null) return
    const onClick = (event: MouseEvent) => {
      if (event.target === dialog) onClose()
    }
    dialog.addEventListener('click', onClick)
    return () => dialog.removeEventListener('click', onClick)
  }, [ref, onClose])
}

export function Sheet({
  open,
  onClose,
  title,
  description,
  size = 'auto',
  action,
  footer,
  children,
}: SheetProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const heading = useId()
  const describing = useId()
  useModal(ref, open)
  useBackdropClose(ref, onClose)
  return (
    <dialog
      ref={ref}
      // Focusable from the script, never by Tab.
      tabIndex={-1}
      aria-labelledby={heading}
      aria-describedby={description === undefined ? undefined : describing}
      data-size={size}
      // Esc: the parent decides, so the sheet stays controlled.
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      className={cx(
        'ds-sheet bg-raised p-0 font-ui text-fg focus-visible:outline-none',
        size === 'full'
          ? 'm-0 h-dvh max-h-none w-full max-w-none min-[900px]:ml-auto min-[900px]:w-[440px] min-[900px]:border-l min-[900px]:border-line'
          : 'mx-auto mt-auto mb-0 max-h-[88dvh] w-full max-w-[560px] rounded-t-lg min-[900px]:my-auto min-[900px]:rounded-lg',
      )}
    >
      <SheetPanel
        size={size}
        onClose={onClose}
        title={title}
        heading={heading}
        action={action}
        description={description}
        describing={describing}
        footer={footer}
      >
        {children}
      </SheetPanel>
    </dialog>
  )
}

/** The sheet's panel: the handle, the header, the body that scrolls and
 * the footer. */
function SheetPanel({
  size,
  onClose,
  title,
  heading,
  action,
  description,
  describing,
  footer,
  children,
}: Omit<SheetProps, 'open' | 'size'> & {
  size: SheetSize
  heading: string
  describing: string
}) {
  return (
    <div
      className={cx(
        'flex flex-col',
        size === 'full' ? 'h-dvh' : 'max-h-[88dvh]',
      )}
    >
      {size === 'auto' && (
        <div
          aria-hidden="true"
          className="mx-auto mt-2 h-1 w-9 shrink-0 rounded-full bg-line-strong min-[900px]:hidden"
        />
      )}
      <header className="flex min-h-14 shrink-0 items-center gap-1 border-b border-line px-1">
        <IconButton icon="close" label="Fechar" onClick={onClose} />
        <h2 id={heading} className="flex-1 truncate text-title-m">
          {title}
        </h2>
        {action}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4">
        {description !== undefined && (
          <p id={describing} className="mb-5 text-body-m text-pretty text-fg-2">
            {description}
          </p>
        )}
        {children}
      </div>
      {footer && (
        <footer className="shrink-0 border-t border-line bg-raised px-4 pt-3 pb-sheet-foot">
          {footer}
        </footer>
      )}
    </div>
  )
}
