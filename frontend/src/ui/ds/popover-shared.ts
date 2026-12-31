import {
  createContext,
  type MouseEvent,
  type MouseEventHandler,
  type PointerEvent,
  type ReactNode,
} from 'react'

// What the popovers' light half (`popover.tsx`) and the half it loads (`popover-parts.tsx`) share.

export type PopoverBase = {
  /** The trigger's name for a screen reader, when its face is no words. */
  label?: string
  /** What the trigger shows. */
  trigger: ReactNode
  triggerClassName: string
  /** The panel's name for a screen reader. */
  title?: string
  align?: 'start' | 'center' | 'end'
  popupClassName?: string
  /** Open from the start (what it holds came back refused). */
  defaultOpen?: boolean
  /** At each press that would open it: true when something else opened in
   * its place (a sheet, on a phone). */
  instead?: () => boolean
  /** Loads what the panel draws. With it, the panel starts to load once she reaches the trigger (the pointer over it,
   * or the focus on it), not only at the press (#4693). */
  preload?: () => Promise<void>
  /** Start data work on a confirmed opening while the popover code loads.
   * Unlike preload, never runs on hover, focus or a cancelled press. */
  onFirstOpen?: () => void
}

/** What a trigger with a `preload` hears. */
export function onReach(preload: PopoverBase['preload']) {
  if (!preload) return undefined
  // The panel loads it again as it draws, and shows there why it failed.
  const reach = () => void preload().catch(() => {})
  return { onPointerEnter: reach, onPointerDown: reach, onFocus: reach }
}

/** A panel's trigger acts as the mouse goes down, not as it comes up (#4841): what Base UI's menus do, and its
 * popovers do not. The click that ends the press then does nothing more. A finger still waits for its tap, which may
 * turn into a scroll. */
export function mousePress() {
  let pointer = ''
  let pressed = false
  return {
    /** Before `down`, which does not say what pressed it. */
    pointed: (event: PointerEvent) => {
      pointer = event.pointerType
      pressed = false
    },
    down: (event: MouseEvent<HTMLButtonElement>) => {
      if (pointer !== 'mouse' || event.button !== 0 || event.ctrlKey) return
      // The browser would take the focus back from what opens.
      event.preventDefault()
      event.currentTarget.click()
      pressed = true
    },
    /** Whether a click only ends a press that did its work. A key's click and a script's count no presses. */
    ends: (event: MouseEvent) => {
      const ends = pressed && event.detail > 0
      pressed = false
      return ends
    },
  }
}

export type PopoverProps = PopoverBase & {
  kind: 'menu' | 'popover'
  /** The panel's content; a function gets what closes it. */
  children: ReactNode | ((close: () => void) => ReactNode)
}

export type MenuLinkProps = {
  href: string
  /** The row is what is on now. */
  current?: boolean
  onClick?: MouseEventHandler<HTMLAnchorElement>
  className?: string
  children: ReactNode
}

/** How a menu draws its rows: given by the loaded menu. */
export const MenuRow = createContext<
  ((props: MenuLinkProps) => ReactNode) | null
>(null)
