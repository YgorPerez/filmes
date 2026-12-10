import type { ReactNode } from 'react'
import { cx } from '../ds/cx'
import { SPOILER } from './spoiler-fold.copy'

// A Resenha with a Spoiler, folded (#1297): a native `<details>` whose
// summary says what a tap does now, "Mostrar spoiler" closed and
// "Esconder spoiler" open, so the fold reads the same before the script.
// Each place keeps its summary's own look (`summaryClassName`).

export function SpoilerFold({
  className,
  summaryClassName,
  children,
}: {
  className?: string
  summaryClassName?: string
  children: ReactNode
}) {
  return (
    <details className={cx('group/spoiler', className)}>
      <summary className={cx('cursor-pointer', summaryClassName)}>
        <span className="group-open/spoiler:hidden">{SPOILER.show}</span>
        <span className="hidden group-open/spoiler:inline">{SPOILER.hide}</span>
      </summary>
      {children}
    </details>
  )
}
