import { useId, useRef, useState, type ReactNode, type RefObject } from 'react'
import { IconButton } from './button'
import { cx } from './cx'
import {
  Sheet as ShadcnSheet,
  SheetContent,
  SheetFooter,
} from '../shadcn/sheet'
import { useDragClose, useModal } from './sheet-behaviour'

// The sheet (#986, #1342): the one layer the design system has, the one every screen's sheet is. On the phone it
// rises from the bottom, never taller than 85% of the screen, with a handle on top: `auto` as tall as its content (a
// select's options, a confirmation), `tall` at the 85% (a film), `full` over the whole screen (the filters). From
// 900px, `auto` sits in the middle and `tall` and `full` are a panel on the right, so the results stay in view.
// Only `page` fills every viewport: a playing title sheet expands at its canonical URL so the video stays mounted.
// `center` (Explorar's Mais filtros, #1478) is `tall` on the phone and a wide box in the middle from 900px, with no
// panel's scrollbar beside the page's. It is shadcn's Sheet (`shadcn/sheet.tsx`) on the native modal `<dialog>`: the focus stays in it and goes back to what
// opened it, Esc closes it, and the page behind does not scroll (`ds/tokens.css`). It closes by its X, by a tap in
// the dimmed room and by dragging its top down. The house lights go down behind it (the scrim fades in); with reduced
// motion it just shows.
//
// The header holds the close button, the title (on two lines at most, never cut short on one, #1590) and one optional
// action (Limpar tudo); the body scrolls on its own, under the header, so the X and the handle stay in view. The
// dialog itself never scrolls (`overflow-clip`): a `scrollIntoView` inside the body would scroll the modal's own box
// too, in Chrome's `overflow: auto`, and take the header off the top (#1590). `scrollSheetTo` scrolls the body alone.
// The footer stays at the foot, above the phone's safe area.

type SheetSize = 'page' | 'auto' | 'tall' | 'full' | 'center'

type SheetProps = {
  open: boolean
  onClose: () => void
  /** The sheet's name, in its header. Without it, `labelledBy` names the
   * sheet by a heading of its own content (a film's title). */
  title?: string
  labelledBy?: string
  /** One or two sentences under the header that say what the sheet is
   * for: the dialog's accessible description. */
  description?: string
  size?: SheetSize
  /** One action in the header, at the end (Limpar tudo). */
  action?: ReactNode
  footer?: ReactNode
  /** Dark in both themes, over the swipe's deck (#420). */
  dark?: boolean
  /** Inside, the old pieces' colour names read as the room's
   * (`ds/bridge.css`). */
  bridge?: boolean
  /** Takes the focus as it opens (a search field); the sheet itself
   * without it. */
  initialFocus?: RefObject<HTMLElement | null>
  children: ReactNode
}

/** The dialog's own place and size, by `size`. */
const PLACE: Record<SheetSize, string> = {
  page: 'm-0 h-dvh max-h-none w-full max-w-none',
  auto: 'mx-auto mt-auto mb-0 max-h-[85dvh] w-full max-w-[560px] rounded-t-lg min-[900px]:my-auto min-[900px]:rounded-lg',
  tall: 'mx-auto mt-auto mb-0 h-[85dvh] max-h-none w-full max-w-none rounded-t-lg min-[900px]:m-0 min-[900px]:ml-auto min-[900px]:h-dvh min-[900px]:w-[440px] min-[900px]:rounded-none min-[900px]:border-l min-[900px]:border-line',
  full: 'm-0 h-dvh max-h-none w-full max-w-none min-[900px]:ml-auto min-[900px]:w-[440px] min-[900px]:border-l min-[900px]:border-line',
  center:
    'mx-auto mt-auto mb-0 h-[85dvh] max-h-none w-full max-w-none rounded-t-lg min-[900px]:my-auto min-[900px]:h-[min(85dvh,720px)] min-[900px]:w-[640px] min-[900px]:rounded-lg',
}

/** The panel's height, under the dialog's. */
const HEIGHT: Record<SheetSize, string> = {
  page: 'h-dvh',
  auto: 'max-h-[85dvh]',
  tall: 'h-[85dvh] min-[900px]:h-dvh',
  full: 'h-dvh',
  center: 'h-[85dvh] min-[900px]:h-[min(85dvh,720px)]',
}

export function Sheet({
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
        data-size={size}
        data-theme={dark ? 'dark' : undefined}
        className={cx(
          'ds-sheet overflow-clip bg-raised p-0 font-ui text-fg focus-visible:outline-none',
          bridge && 'ds-bridge',
          PLACE[size],
        )}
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

/** Every sheet's header (#1650): the handle on a phone, then the X at the
 * start, the title (on two lines at most) and one optional action. The
 * Sheet's own, and the rating strip's at the foot of Dar notas. */
export function SheetHeader({
  onClose,
  closeLabel = 'Fechar',
  title,
  heading,
  action,
}: {
  onClose: () => void
  closeLabel?: string
  /** Without it, an empty room keeps the action at the end. */
  title?: ReactNode
  /** The heading's id, the dialog's name. */
  heading: string
  action?: ReactNode
}) {
  return (
    <>
      <div
        aria-hidden="true"
        className="mx-auto mt-2 h-1 w-9 rounded-full bg-line-strong min-[900px]:hidden"
      />
      <header className="flex min-h-14 items-center gap-1 px-1 py-1">
        <IconButton
          className="size-12 shrink-0"
          icon="close"
          label={closeLabel}
          onClick={onClose}
        />
        {title === undefined ? (
          <span className="flex-1" />
        ) : (
          <h2
            id={heading}
            className="line-clamp-2 min-w-0 flex-1 text-title-m text-balance"
          >
            {title}
          </h2>
        )}
        {action}
      </header>
    </>
  )
}
