import type { ReactNode } from 'react'
import { type ScreenBack, ScreenBackLink } from './screen-back-link'
import { cx } from './cx'
import { BESIDE, COLUMN, COLUMNS, LEVEL, PAGE_TITLE, STAYS } from './page-title'

// The title and what the page is for, alone: for a page with no way back of its own, or whose frame draws it.

export function PageHead({ title, lead }: { title: string; lead?: string }) {
  return <PageHeader title={title} lead={lead} />
}

// A screen's head (#992): the way back to the tab's landing, the title and one line of what the screen is for. The
// way back is a plain link at the top left, 44px tall, so a screen whose own action bar hides the tabs on the phone
// still leads out. The title is the condensed display; `aside` holds the one thing that sits beside it (a count, a
// link).

export function PageHeader({
  title,
  lead,
  back,
  aside,
}: {
  title: string
  /** One line under the title. */
  lead?: ReactNode
  /** The landing it came from: its address and its name ("Explorar"). */
  back?: ScreenBack
  aside?: ReactNode
}) {
  return (
    <header className="flex flex-col font-ui text-fg">
      {back && (
        <div className="mb-1 flex">
          <ScreenBackLink back={back} />
        </div>
      )}
      <div className="flex items-end justify-between gap-3">
        <h1 className={PAGE_TITLE}>{title}</h1>
        {aside && <div className="shrink-0 pb-1">{aside}</div>}
      </div>
      {lead && (
        <p className="mt-1 max-w-[60ch] text-body-m text-pretty text-fg-2">
          {lead}
        </p>
      )}
    </header>
  )
}

// A screen under a tab (#994): the way back to the tab's landing at the top left (44px, always there, also when the
// screen has its own action bar), the title in the condensed display face, one line under it of what the screen is
// for, and the screen's own actions at the right of the title. The column is the app's (`max-w-page`), and
// the desktop's from 900px (`max-w-wide`), with the 16px gutter, on the room's canvas.
//
// A screen that has moved may still hold an old piece that other tabs share (a Pessoa's sections, the film search, a
// chart). `ds-bridge` (`bridge.css`) points the old colour and font names at the room's inside the screen, so those
// pieces read as the room until they move too.

export function Screen({
  title,
  lead,
  back,
  actions,
  wide = false,
  beside = false,
  children,
}: {
  title: string
  /** One line under the title: what the screen holds. */
  lead?: ReactNode
  back?: ScreenBack
  /** At the right of the title: a small action (Nova lista). */
  actions?: ReactNode
  /** Past 720px under 900px too, for a grid of posters or a chart. */
  wide?: boolean
  /** From 900px the head stands beside the content (`BESIDE`). */
  beside?: boolean
  children: ReactNode
}) {
  return (
    <main className="ds-bridge bg-canvas font-ui text-fg">
      <div
        className={cx(
          'mx-auto px-gutter pt-2 min-[900px]:pt-6',
          wide ? 'max-w-wide' : 'max-w-page min-[900px]:max-w-wide',
          beside ? BESIDE : COLUMN,
        )}
      >
        <header className={cx('flex flex-col gap-1', beside && STAYS)}>
          {back && <ScreenBackLink back={back} />}
          <div className="flex items-start justify-between gap-3">
            <h1 className={PAGE_TITLE}>{title}</h1>
            {actions && (
              <div className="flex shrink-0 gap-2 pt-1">{actions}</div>
            )}
          </div>
          {lead && (
            <p className="max-w-[60ch] text-body-m text-pretty text-fg-2">
              {lead}
            </p>
          )}
        </header>
        {beside ? (
          <div className={cx(COLUMN, back && LEVEL)}>{children}</div>
        ) : (
          children
        )}
      </div>
    </main>
  )
}

/** A page's sections in two halves from 900px (`COLUMNS`), one column in the
 * same order below. `className` gives another gap than the page's. */
export function Halves({
  className,
  left,
  right,
}: {
  className?: string
  left: ReactNode
  right: ReactNode
}) {
  return (
    <div className={cx(COLUMNS, className)}>
      <div className={cx(COLUMN, className)}>{left}</div>
      <div className={cx(COLUMN, className)}>{right}</div>
    </div>
  )
}
