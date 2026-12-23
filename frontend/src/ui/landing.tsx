import type { ReactNode } from 'react'
import { cx } from './ds/cx'

/** A menu page's column (#2947): what it is about over its rows on the
 * phone, and beside them from 900px, where one narrow column left a third of
 * the page empty. */
export const BESIDE =
  'flex flex-col gap-section min-[900px]:grid min-[900px]:grid-cols-[20rem_minmax(0,1fr)] min-[900px]:items-start min-[900px]:gap-x-12'

/** A tab's landing, Amigos or Você: the title and the design system's canvas
 * under it. From 900px it starts where the bar does: Amigos' Feed reads down
 * in one column (#1456), and Você's face stands beside her rows (#2947). */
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
        {/* `head` stands beside the rows on a wide page, over them on the
            phone (#2947). */}
        {head && notice}
        <div className={head ? BESIDE : 'contents'}>
          <header className={cx('max-w-page', !!search && 'relative')}>
            {head ?? (
              <h1 className="pr-24 text-display wrap-anywhere font-stretch-condensed min-[900px]:text-display-wide">
                {title}
              </h1>
            )}
            {search}
          </header>
          {!head && notice}
          <div
            className={cx('flex flex-col gap-section', !head && 'max-w-page')}
          >
            {children}
          </div>
        </div>
      </div>
    </main>
  )
}
