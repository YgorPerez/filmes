import type { ReactNode } from 'react'
import { MENU_DOTS, MENU_PANEL } from './button-class'
import { cx } from './cx'
import { Icon } from './icons'
import { Popover } from './popover'

// The ⋯ of a list's row (#1368): the row keeps one action in sight and the rest wait here, so a list of twenty rows
// does not repeat twenty buttons. A panel under the ⋯, from its right edge (`Popover`, shadcn's Popover, #2745); the
// rows are `MENU_ROW` links or buttons. A screen's head uses it too (the Casa's Renomear and Excluir, #1461), with a
// wider panel that holds a form.

export function RowMenu({
  label,
  open,
  panelClassName,
  children,
}: {
  /** The ⋯'s name for a screen reader: "Mais sobre O Farol". */
  label: string
  /** Open from the start: what it holds came back refused. */
  open?: boolean
  /** The panel's width, for a menu that holds a form. */
  panelClassName?: string
  /** A function gets what closes the menu. */
  children: ReactNode | ((close: () => void) => ReactNode)
}) {
  return (
    <Popover
      label={label}
      defaultOpen={open}
      align="end"
      triggerClassName={MENU_DOTS}
      trigger={<Icon name="more" size={22} />}
      popupClassName={cx(`w-max max-w-72 ${MENU_PANEL}`, panelClassName)}
    >
      {children}
    </Popover>
  )
}
