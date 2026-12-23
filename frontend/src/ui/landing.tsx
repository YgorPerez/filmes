import type { ReactNode } from 'react'
import { cx } from './ds/cx'

/** A tab's landing, Amigos or Você: the title, a line under it and the
 * design system's canvas under them. From 900px the wide column, with the
 * lists two by two (#1427); `single` keeps one column, for Amigos' Feed. */
export function Landing({
  title,
  avatar,
  lead,
  search,
  notice,
  single = false,
  children,
}: {
  title: string
  /** Her face, at the left of the title and the line under it (#2834). */
  avatar?: ReactNode
  /** Under the title: the e-mail she entered with, on Você. */
  lead?: ReactNode
  search?: ReactNode
  /** Over the lists, the whole width: Você's update that waits (#2945). */
  notice?: ReactNode
  /** One column at every width: Amigos' Feed, which reads down (#1456). */
  single?: boolean
  children: ReactNode
}) {
  // The page's `main`, so a screen reader jumps to it (#1060).
  return (
    <main className="bg-canvas font-ui text-fg">
      <div className="mx-auto flex max-w-page flex-col gap-section px-gutter pt-6 min-[900px]:max-w-wide min-[900px]:pt-10">
        <header
          className={cx(
            !!search && 'relative max-w-page',
            !!avatar && 'flex items-center gap-4',
          )}
        >
          {avatar}
          <div className="min-w-0">
            <h1 className="pr-12 text-display wrap-anywhere font-stretch-condensed min-[900px]:text-display-wide">
              {title}
            </h1>
            {search}
            {lead && (
              <p className="mt-1 text-body-m wrap-anywhere text-fg-2">{lead}</p>
            )}
          </div>
        </header>
        {notice}
        <div
          className={
            single
              ? 'flex max-w-page flex-col gap-section'
              : 'flex flex-col gap-section min-[900px]:grid min-[900px]:grid-cols-2 min-[900px]:items-start min-[900px]:gap-x-8'
          }
        >
          {children}
        </div>
      </div>
    </main>
  )
}
