import type { ReactNode } from 'react'
import { CREDITS_PATH, SiteFooter } from './kit/site-footer'
import { SHELL } from './shell.copy'

// The frame of a page with no Dono, apart from the app shell (`shell.tsx`)
// so `/entrar`, the 404 and the error outside the shell do not load the
// Dono's bar, its search and its menu (#898). `Brand` and `BAR` are the
// app shell's too.

/** "filmes", leading home, in the 44px link of the bar. */
export function Brand() {
  return (
    <a
      href="/"
      aria-label={SHELL.home}
      className="inline-flex min-h-touch items-center font-display text-brand text-case-ink no-underline"
    >
      {SHELL.brand}
    </a>
  )
}

export const BAR = 'mx-auto flex min-h-[56px] items-center px-2xl py-2xs'

/** A page with no Dono (the 404 and the error outside the shell,
 * `/creditos` logged out): the case-black bar with "filmes" leading home,
 * over the page, in the 720px column, and the footer. The page carries its
 * own way in, so the bar has no Entrar. `path` is the page's, so the
 * footer knows when it is on the credits. */
export function OutsideShell({
  path = '',
  signIn = false,
  children,
}: {
  path?: string
  /** "Entrar" at the bar's right, for a public page a visitor reads
   * (the Perfil, #594). */
  signIn?: boolean
  children: ReactNode
}) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="bg-case text-case-ink">
        <div className={`${BAR} max-w-[720px] justify-between`}>
          <Brand />
          {signIn && (
            <a
              href="/entrar"
              className="inline-flex min-h-touch items-center font-display text-control text-case-ink underline underline-offset-3"
            >
              {SHELL.signIn}
            </a>
          )}
        </div>
      </header>
      {children}
      <SiteFooter current={path === CREDITS_PATH} />
    </div>
  )
}
