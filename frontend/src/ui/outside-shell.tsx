import { AppLink } from '#/ui/app-link'
import type { ReactNode } from 'react'
import { buttonClass } from './ds/button-class'
import { SHELL } from './shell.copy'
import { SkipLink, SkipTarget } from './skip-link'

// The frame of a page with no Dono, apart from the app shell (`shell.tsx`)
// so `/entrar`, the 404 and the error outside the shell do not load the
// Dono's tabs (#898).

/** "filmes", leading home, in the 44px link of the bar: the design
 * system's word mark (#993), as the tab bar writes it from 900px. */
function Brand() {
  return (
    <AppLink
      href="/"
      aria-label={SHELL.home}
      className="inline-flex min-h-11 items-center rounded-sm text-title-m text-brand-ink no-underline font-stretch-condensed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
    >
      {SHELL.brand}
    </AppLink>
  )
}

/** The design system's raised bar, as `OutsideShell` draws it (#1035: the
 * guest flow went from this black bar to the light pages), with "filmes"
 * as a name, not a link, over a page someone opens without a Conta
 * (`/entrar`, the Session link): there, the start page would only be
 * Entrar again. `column` is the page's width, so "filmes" sits over its
 * left edge (#921: the guest's page had no name of the site at all). */
export function BrandBar({ column }: { column: string }) {
  return (
    <header className="border-b border-line bg-raised font-ui">
      <p
        className={`mx-auto flex min-h-14 items-center px-4 text-title-m text-brand-ink font-stretch-condensed ${column}`}
      >
        {SHELL.brand}
      </p>
    </header>
  )
}

/** A page with no Dono (the 404 and the error outside the shell,
 * `/creditos` logged out, the public Perfil for a visitor): the design
 * system's raised bar (#993) with "filmes" leading home, over the page, in
 * the 720px column. No footer: the credits link lives only in Você,
 * `/entrar` and the Session link's pages (#1537). The page carries its own
 * way in, so the bar has no Entrar. */
export function OutsideShell({
  signIn = false,
  children,
}: {
  /** "Entrar" at the bar's right, for a public page a visitor reads
   * (the Perfil, #594); a path is where it leads, when the login comes
   * back to the page (a title's, #1175). */
  signIn?: boolean | string
  children: ReactNode
}) {
  return (
    <div className="flex min-h-dvh flex-col">
      <SkipLink />
      <header className="border-b border-line bg-raised font-ui text-fg">
        <div className="mx-auto flex min-h-14 max-w-page items-center justify-between px-4">
          <Brand />
          {signIn && (
            <AppLink
              href={typeof signIn === 'string' ? signIn : '/entrar'}
              className={buttonClass({ variant: 'secondary' })}
            >
              {SHELL.signIn}
            </AppLink>
          )}
        </div>
      </header>
      <SkipTarget>{children}</SkipTarget>
    </div>
  )
}
