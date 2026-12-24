import type { ReactNode } from 'react'
import { cx } from './ds/cx'
import { BESIDE, COLUMN, STAYS } from './ds/page-title'

/** A tab's landing, Amigos or Você: the title and the design system's canvas
 * under it. From 900px it starts where the bar does, with what it is about at
 * the left and its rows or its Feed beside it (#2947, #2962). */
export function Landing({
  title,
  head,
  beside,
  notice,
  children,
}: {
  title?: string
  /** In the title's place: Você's face and name, which open her Perfil
   * (#2972). It holds the page's `h1`. */
  head?: ReactNode
  /** Beside the title, at its right, and under it. */
  beside?: ReactNode
  /** Over the lists, the whole width: Você's update that waits (#2945). */
  notice?: ReactNode
  children: ReactNode
}) {
  // The page's `main`, so a screen reader jumps to it (#1060).
  return (
    <main className="bg-canvas font-ui text-fg">
      <div className="mx-auto flex max-w-page flex-col gap-section px-gutter pt-6 min-[900px]:max-w-wide min-[900px]:pt-10">
        {head && notice}
        <div className={BESIDE}>
          <header className={cx(STAYS, !!beside && 'relative')}>
            {head ?? (
              <h1 className="pr-44 text-display wrap-anywhere font-stretch-condensed min-[900px]:text-display-wide">
                {title}
              </h1>
            )}
            {beside}
          </header>
          <div className={COLUMN}>
            {!head && notice}
            {children}
          </div>
        </div>
      </div>
    </main>
  )
}
