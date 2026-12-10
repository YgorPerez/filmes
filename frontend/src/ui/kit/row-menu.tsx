import type { ReactNode } from 'react'
import { MENU_PANEL } from '../ds/menu-row'
import { Icon } from '../ds/icons'
import { mergeClasses } from './class-merge'
import { closeOnOutside } from './dismiss'

// The ⋯ of a list's row (#1368): the row keeps one action in sight and
// the rest wait here, so a list of twenty rows does not repeat twenty
// buttons. A `<details>`, so it opens without the JavaScript; with it, a
// tap outside or Esc closes it (`closeOnOutside`). The panel opens under
// the ⋯, from its right edge; the rows are `MENU_ROW` links or buttons.
// `relative z-10`: it sits over a row whose title stretches over it.
// A screen's head uses it too (the Casa's Renomear and Excluir, #1461),
// with a wider panel that holds a form.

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
  children: ReactNode
}) {
  return (
    <details
      ref={closeOnOutside}
      open={open}
      className="relative z-10 shrink-0 open:z-30"
    >
      <summary
        aria-label={label}
        className="inline-flex size-11 cursor-pointer list-none items-center justify-center rounded-full text-fg-2 transition-colors duration-(--duration-state) hover:bg-sunken hover:text-fg focus-visible:outline-2 focus-visible:outline-brand-ink [&::-webkit-details-marker]:hidden"
      >
        <Icon name="more" size={22} />
      </summary>
      <div
        className={mergeClasses(
          `absolute right-0 z-20 mt-1 flex w-max max-w-72 flex-col ${MENU_PANEL}`,
          panelClassName,
        )}
      >
        {children}
      </div>
    </details>
  )
}
