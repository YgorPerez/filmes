import type { ReactNode } from 'react'
import { PAGE_TITLE } from './ds/page-title'

// The frame of a page for an address that leads nowhere (`outside-shell.tsx`'s 404), of one that did not open
// (`lost-page.tsx`) and of one the profile in use does not open (`profile-refused.tsx`).

/** A lost page's title, line and ways out. */
export function Page({
  title,
  lead,
  children,
}: {
  title: string
  lead?: string
  children?: ReactNode
}) {
  return (
    <main className="mx-auto flex w-full max-w-page flex-col gap-6 px-gutter pt-8">
      <div className="flex flex-col gap-1">
        <h1 className={PAGE_TITLE}>{title}</h1>
        {lead && (
          <p className="max-w-[60ch] text-pretty text-body-m text-fg-2">
            {lead}
          </p>
        )}
      </div>
      {children && (
        <div className="flex flex-wrap items-center gap-3">{children}</div>
      )}
    </main>
  )
}
