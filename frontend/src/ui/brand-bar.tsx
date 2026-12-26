import type { ReactNode } from 'react'
import { Logo } from './ds/logo'

/** The design system's raised bar, as `OutsideShell` draws it (#1035: the
 * guest flow went from this black bar to the light pages), with the Finder
 * mark as a name, not a link, over a page someone opens without a Conta
 * (`/entrar`, the Session link): there, the start page would only be
 * Entrar again. `column` is the page's width, so the mark sits over its
 * left edge (#921: the guest's page had no name of the site at all). */
export function BrandBar({
  column,
  aside,
}: {
  column: string
  /** At the bar's right. */
  aside?: ReactNode
}) {
  return (
    <header className="border-b border-line bg-raised font-ui">
      <div
        className={`mx-auto flex min-h-14 items-center justify-between gap-4 px-4 text-fg ${column}`}
      >
        <Logo variant="bar" height={24} />
        {aside}
      </div>
    </header>
  )
}
