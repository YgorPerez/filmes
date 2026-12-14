import { AppLink } from '#/ui/app-link'
import type { ReactNode } from 'react'
import { formButtonClass } from './ds/button-class'
import { InlineIcon as Icon } from './ds/icons'

/** The frame of the Imports screens: the letreiro and the way back. */
export function ImportsFrame({
  back,
  backTo,
  children,
}: {
  back: string
  backTo: string
  children: ReactNode
}) {
  return (
    <main className="mx-auto flex max-w-[720px] flex-col gap-3xl px-2xl py-3xl">
      <header className="flex flex-wrap items-center justify-between gap-xl">
        {/* A way back, not a chip: the arrow and a link (#923). */}
        <AppLink
          href={backTo}
          className={formButtonClass({ variant: 'link', className: 'gap-xs' })}
        >
          <Icon name="arrow" className="size-[18px] rotate-180" />
          {back}
        </AppLink>
      </header>
      {children}
    </main>
  )
}
