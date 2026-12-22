import { useEffect, useState, type ReactNode, type RefObject } from 'react'
import type { SheetSize } from '../shadcn/sheet'
import { onDemand } from './on-demand'

// The sheet (#986, #1342): the one layer the design system has, the one every screen's sheet is. On the phone it
// rises from the bottom, never taller than 85% of the screen, with a handle on top: `auto` as tall as its content (a
// select's options, a confirmation), `tall` at the 85% (a film), `full` over the whole screen (the filters). From
// 900px, `auto` sits in the middle and `tall` and `full` are a panel on the right, so the results stay in view.
// Only `page` fills every viewport: a playing title sheet expands at its canonical URL so the video stays mounted.
// `center` (Explorar's Mais filtros, #1478) is `tall` on the phone and a wide box in the middle from 900px, with no
// panel's scrollbar beside the page's. It is shadcn's Sheet (`shadcn/sheet.tsx`, drawn in `sheet-dialog.tsx`) on the native modal `<dialog>`: the
// focus stays in it and goes back to what opened it, Esc and the phone's Back close it, and the page behind does not
// scroll (`ds/tokens.css`). It closes by its X, by a tap in the dimmed room and by
// dragging its top down. The house lights go down behind it (the scrim fades in); with reduced motion it just shows.
//
// The header holds the close button, the title (on two lines at most, never cut short on one, #1590) and one optional
// action (Limpar tudo); the body scrolls on its own, under the header, so the X and the handle stay in view. The
// dialog itself never scrolls (`overflow-clip`): a `scrollIntoView` inside the body would scroll the modal's own box
// too, in Chrome's `overflow: auto`, and take the header off the top (#1590). `scrollSheetTo` scrolls the body alone.
// The footer stays at the foot, above the phone's safe area.

//
// Base UI's Dialog is not in the page until it is needed (#2747): a sheet that never opened renders nothing, and its
// module (`sheet-dialog.tsx`) loads the first time one opens, or sooner, at the first press of a button on a page
// that has a sheet, since a sheet opens from a button. Once open, the sheet stays in the page while closed, so what
// it holds keeps its state.

export type SheetProps = {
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

const dialog = onDemand(async () => (await import('./sheet-dialog')).default)

/** Loads the open sheet's module; a sheet that opens after it is drawn at
 * once. */
export const preloadSheet = dialog.preload

export function Sheet(props: SheetProps) {
  // Fixed when it first opens: at once, or after its module arrives.
  const [drawn, setDrawn] = useState(() => drawing(props.open))
  if (drawn === null && props.open) setDrawn(drawing(true))
  usePreloadOnPress(drawn === null)
  if (drawn === null) return null
  return dialog.draw(drawn === 'now', props, null)
}

const drawing = (open: boolean) =>
  open ? (dialog.isLoaded() ? 'now' : 'loading') : null

/** Starts loading the open sheet at the first press of a button, the
 * intent that comes before a sheet opens. */
function usePreloadOnPress(waiting: boolean) {
  useEffect(() => {
    if (!waiting) return
    const press = (event: Event) => {
      if (!(event.target instanceof Element)) return
      if (event.target.closest('button, [role="button"]') === null) return
      void dialog.preload()
      stop()
    }
    const stop = () => {
      document.removeEventListener('pointerdown', press, true)
      document.removeEventListener('keydown', press, true)
    }
    document.addEventListener('pointerdown', press, true)
    document.addEventListener('keydown', press, true)
    return stop
  }, [waiting])
}
