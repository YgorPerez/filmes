import type { ReactNode } from 'react'
import { cx } from './cx'
import { InlineIcon as Icon, Icon as RowMenuIcon } from './icons'
import { MENU_PANEL } from './button-class'
import { Popover } from './popover'

// A fold with no box of its own (#274): a row of the touch height, its
// label and the drawn chevron, turned up while open, with a rule above it, as
// the import page's "Como baixar" rows and the queue's cards. For more of
// what a slip already shows, or a way that is not the recommended one,
// inside a slip, where a bordered fold would be a card inside a card. The
// → stays for links that leave the page.

export function FoldRow({
  id,
  name,
  summary,
  open,
  rule = true,
  className,
  onOpen,
  children,
}: {
  /** For a link to the fold (`#id`). */
  id?: string
  /** Folds of the same name open one at a time (#1421). */
  name?: string
  summary: ReactNode
  /** Open from the start: what it holds came back refused. */
  open?: boolean
  /** The rule above: off for the first row of a list. */
  rule?: boolean
  className?: string
  /** Each time it opens: what it holds loads then. */
  onOpen?: () => void
  children: ReactNode
}) {
  return (
    <details
      id={id}
      name={name}
      open={open}
      onToggle={(event) => {
        if (event.currentTarget.open) onOpen?.()
      }}
      className={cx(
        'scroll-mt-2xl',
        rule ? 'border-t border-rule' : undefined,
        className,
      )}
    >
      <summary className="flex min-h-touch cursor-pointer list-none items-center justify-between gap-md font-display text-row-title select-none [&::-webkit-details-marker]:hidden">
        {summary}
        {/* Only its own fold turns it: a group variant would match an open
            fold around this one too. */}
        <Icon
          name="chevron"
          className="size-[18px] shrink-0 text-ink-2 transition-[rotate] motion-reduce:transition-none [details[open]>summary>&]:rotate-180"
        />
      </summary>
      <div className="flex flex-col gap-lg pt-xs pb-md">{children}</div>
    </details>
  )
}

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
      triggerClassName="relative z-10 inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-fg-2 transition-colors duration-(--duration-state) hover:bg-sunken hover:text-fg focus-visible:outline-2 focus-visible:outline-brand-ink"
      trigger={<RowMenuIcon name="more" size={22} />}
      popupClassName={cx(`w-max max-w-72 ${MENU_PANEL}`, panelClassName)}
    >
      {children}
    </Popover>
  )
}
