import type { ReactNode, RefObject } from 'react'
import type { SheetSize } from '../shadcn/sheet'

// What a sheet takes: `sheet.tsx`, and the `sheet-dialog.tsx` it loads.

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
  /** Takes the focus as it opens (a search field); the sheet itself
   * without it. */
  initialFocus?: RefObject<HTMLElement | null>
  children: ReactNode
}
