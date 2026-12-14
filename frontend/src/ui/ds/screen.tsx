import { AppLink } from '#/ui/app-link'
import type { ReactNode } from 'react'
import { cx } from './cx'
import { Icon } from './icons'

// A screen under a tab (#994): the way back to the tab's landing at the
// top left (44px, always there, also when the screen has its own action
// bar), the title in the condensed display face, one line under it of what
// the screen is for, and the screen's own actions at the right of the
// title. The column is the app's (`max-w-page`, or `max-w-wide`),
// with the 16px gutter, on the room's canvas.
//
// A screen that has moved may still hold an old piece that other tabs
// share (a Pessoa's sections, the film search, a chart). `ds-bridge`
// (`bridge.css`) points the old colour and font names at the room's inside
// the screen, so those pieces read as the room until they move too.

export interface ScreenBack {
  href: string
  /** The place it goes back to ("Você"). */
  label: string
}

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
          'mx-auto flex flex-col gap-6 px-4 pt-2 pb-10 min-[900px]:pt-6',
          wide ? 'max-w-wide' : 'max-w-page',
        )}
      >
        <header className="flex flex-col gap-1">
          {back && <ScreenBackLink back={back} />}
          <div className="flex items-start justify-between gap-3">
            <h1 className="min-w-0 text-display text-balance font-stretch-condensed min-[900px]:text-display-wide">
              {title}
            </h1>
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

/** The way back of a screen, alone: for a screen that draws its own head
 * (Meu gosto, with her name and the tabs under it). */
export function ScreenBackLink({ back }: { back: ScreenBack }) {
  return (
    <AppLink
      href={back.href}
      data-back=""
      className="-ml-3 inline-flex min-h-11 items-center gap-1 self-start rounded-sm pr-3 pl-1 text-control-s text-brand-ink no-underline focus-visible:outline-2 focus-visible:outline-brand-ink"
    >
      <Icon name="back" size={22} />
      {back.label}
    </AppLink>
  )
}
