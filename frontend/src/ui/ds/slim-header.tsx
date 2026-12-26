import type { ReactNode } from 'react'
import { cx } from './cx'

// The bar that stays at the top with the brand and her face (#3674, spec #3671): slim on a phone, 64px from 900px. What
// it covers follows it by `base.css`, from its `data-slim-header`: where the page's own bars stick (`--page-top`) and
// where an anchor or the focus stops. A phone's page with an action bar hides it there, as the shell does the tabs. It
// is a direct child of the shell (`group/shell`), before the page, and the shell says `--page-top` from 900px.

export function SlimHeader({
  phone = false,
  wide = false,
  column,
  children,
}: {
  /** Only on a phone: from 900px the tabs' bar is the top one. */
  phone?: boolean
  /** From one side of the screen to the other, over the Finder's home. */
  wide?: boolean
  /** The page's column, when it is not `wide`. */
  column?: string
  children: ReactNode
}) {
  return (
    <header
      data-slim-header=""
      className={cx(
        'sticky top-0 z-10 flex items-center font-ui text-fg min-[900px]:h-16',
        'max-[899px]:group-has-[[data-action-bar]]/shell:hidden',
        phone && 'min-[900px]:hidden',
        wide ? 'bg-canvas' : 'border-b border-line bg-raised',
      )}
    >
      <div
        className={cx(
          'flex min-h-14 w-full items-center justify-between px-gutter',
          wide ? 'min-[900px]:px-gutter-wide' : cx('mx-auto', column),
        )}
      >
        {children}
      </div>
    </header>
  )
}
