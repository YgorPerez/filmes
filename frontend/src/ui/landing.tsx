import type { ReactNode } from 'react'
import { cx } from './ds/cx'

/** A tab's landing, Amigos or Você: the title and the design system's canvas
 * under it. From 900px it starts where the bar does, one column at every
 * width: a Feed and a short list both read down (#1456, #2972). */
export function Landing({
  title,
  head,
  search,
  notice,
  children,
}: {
  title?: string
  /** In the title's place: Você's face and name, which open her Perfil
   * (#2972). It holds the page's `h1`. */
  head?: ReactNode
  search?: ReactNode
  /** Over the lists, the whole width: Você's update that waits (#2945). */
  notice?: ReactNode
  children: ReactNode
}) {
  // The page's `main`, so a screen reader jumps to it (#1060).
  return (
    <main className="bg-canvas font-ui text-fg">
      <div className="mx-auto flex max-w-page flex-col gap-section px-gutter pt-6 min-[900px]:max-w-wide min-[900px]:pt-10">
        <header className={cx('max-w-page', !!search && 'relative')}>
          {head ?? (
            <h1 className="pr-24 text-display wrap-anywhere font-stretch-condensed min-[900px]:text-display-wide">
              {title}
            </h1>
          )}
          {search}
        </header>
        {notice}
        <div className="flex max-w-page flex-col gap-section">{children}</div>
      </div>
    </main>
  )
}
