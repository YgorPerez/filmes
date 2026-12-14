import { AppLink } from '#/ui/app-link'
import type { ReactNode } from 'react'
import { cx } from './ds/cx'
import { Icon } from './ds/icons'

// The frame of every screen under Amigos (#993, map #985): the design
// system's canvas, the 720px column with the 16px gutter, the way back on
// a screen one step down (a Perfil's followers go back to the Perfil), the
// title set condensed, a line under it, then the screen. While its data
// comes, `busy` tells the screen reader once, and the screen draws its own
// skeleton in place of what it waits for.

export function SocialPage({
  title,
  lead,
  back,
  busy = false,
  aside,
  head,
  children,
}: {
  title: ReactNode
  /** One line under the title. */
  lead?: ReactNode
  /** The screen one step up: a Perfil, Amigos. */
  back?: { href: string; label: string }
  busy?: boolean
  /** Beside the title, at its right (a Perfil's count of films). */
  aside?: ReactNode
  /** A head of its own in place of the title, the way back and `aside`:
   * Explorar's tabs over Chegou (#1478), whose current tab names it. */
  head?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="min-h-full bg-canvas font-ui text-fg">
      <main
        aria-busy={busy || undefined}
        className="mx-auto flex max-w-page flex-col gap-6 px-4 pt-3 pb-10 min-[900px]:pt-8"
      >
        {head}
        <header
          className={cx(
            'flex flex-col gap-1',
            back === undefined && head === undefined && 'pt-3',
            head !== undefined && '-mt-3',
          )}
        >
          {head === undefined && back && (
            <AppLink
              href={back.href}
              data-back=""
              className="-ml-2 inline-flex min-h-11 items-center gap-1 self-start rounded-sm pr-2 text-control-s text-brand-ink no-underline focus-visible:outline-2 focus-visible:outline-brand-ink"
            >
              <Icon name="back" size={20} />
              {back.label}
            </AppLink>
          )}
          {head === undefined && (
            <div className="flex items-start justify-between gap-3">
              <h1 className="min-w-0 text-display text-balance break-words font-stretch-condensed min-[900px]:text-display-wide">
                {title}
              </h1>
              {aside}
            </div>
          )}
          {lead && (
            <div className="text-body-m text-pretty text-fg-2">{lead}</div>
          )}
          {busy && <p className="sr-only">Carregando…</p>}
        </header>
        {children}
      </main>
    </div>
  )
}
