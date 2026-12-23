import type { ReactNode } from 'react'
import type { ScreenBack } from './screen-back'
import { ScreenBackLink } from './screen-back-link'
import { cx } from './cx'
import { PAGE_TITLE } from './page-title'

// A screen under a tab (#994): the way back to the tab's landing at the top left (44px, always there, also when the
// screen has its own action bar), the title in the condensed display face, one line under it of what the screen is
// for, and the screen's own actions at the right of the title. The column is the app's (`max-w-page`, or
// `max-w-wide`), with the 16px gutter, on the room's canvas.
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
  children,
}: {
  title: string
  /** One line under the title: what the screen holds. */
  lead?: ReactNode
  back?: ScreenBack
  /** At the right of the title: a small action (Nova lista). */
  actions?: ReactNode
  /** The wide column, for a grid of posters or a chart. */
  wide?: boolean
  children: ReactNode
}) {
  return (
    <main className="ds-bridge bg-canvas font-ui text-fg">
      <div
        className={cx(
          'mx-auto flex flex-col gap-6 px-gutter pt-2 min-[900px]:pt-6',
          wide ? 'max-w-wide' : 'max-w-page',
        )}
      >
        <header className="flex flex-col gap-1">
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
        {children}
      </div>
    </main>
  )
}
