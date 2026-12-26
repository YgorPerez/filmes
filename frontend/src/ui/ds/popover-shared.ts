import { createContext, type MouseEventHandler, type ReactNode } from 'react'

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
