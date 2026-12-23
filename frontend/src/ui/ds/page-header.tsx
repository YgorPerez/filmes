import type { ReactNode } from 'react'
import type { ScreenBack } from './screen-back'
import { ScreenBackLink } from './screen-back-link'
import { PAGE_TITLE } from './page-title'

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
