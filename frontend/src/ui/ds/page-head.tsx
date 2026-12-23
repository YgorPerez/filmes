import type { ReactNode } from 'react'
import type { ScreenBack } from './screen-back'
import { ScreenBackLink } from './screen-back-link'
import { cx } from './cx'
import { BESIDE, COLUMN, LEVEL, PAGE_TITLE, STAYS } from './page-title'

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
