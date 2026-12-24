import type { ReactNode } from 'react'
import { BrandBar } from './outside-shell'

/** A page of one card under the Finder mark, as `/entrar`'s: what someone
 * opens to answer one question (`/confirmar`, the Link da Casa). `title` is
 * the id of the card's heading. */
export function CardPage({
  title,
  busy,
  children,
}: {
  title: string
  busy?: boolean
  children: ReactNode
}) {
  return (
    <div className="flex min-h-dvh flex-col">
      <BrandBar column="max-w-[464px]" />
      <main className="mx-auto flex w-full max-w-[464px] flex-col px-4 py-8 sm:pt-14">
        <section
          aria-labelledby={title}
          aria-busy={busy}
          className="flex flex-col gap-4 rounded-lg border border-line bg-raised p-6 text-fg"
        >
          {children}
        </section>
      </main>
    </div>
  )
}
