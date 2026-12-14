import { AppLink } from '#/ui/app-link'
import type { ReactNode } from 'react'
import { Icon } from './icons'

// A screen's head (#992): the way back to the tab's landing, the title and
// one line of what the screen is for. The way back is a plain link at the
// top left, 44px tall, so a screen whose own action bar hides the tabs on
// the phone still leads out. The title is the condensed display; `aside`
// holds the one thing that sits beside it (a count, a link).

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
  back?: { href: string; label: string }
  aside?: ReactNode
}) {
  return (
    <header className="flex flex-col font-ui text-fg">
      {back && (
        <AppLink
          href={back.href}
          data-back=""
          className="-ml-2 inline-flex min-h-11 items-center gap-1 self-start rounded-sm pr-2 text-control-s text-brand-ink no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
        >
          <Icon name="back" size={20} />
          {back.label}
        </AppLink>
      )}
      <div className="flex items-end justify-between gap-3">
        <h1 className="min-w-0 text-display text-balance font-stretch-condensed min-[900px]:text-display-wide">
          {title}
        </h1>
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
