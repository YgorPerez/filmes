import type { ReactNode } from 'react'
import { SHELL } from './tab-of'
import { AppLink } from './app-link'
import { buttonClass } from './ds/button-class'

// "Pular para o conteúdo" (#1060): the first stop of the Tab key on every
// page, hidden until it has the focus, so the keyboard skips the tab bar
// and lands on the page. The shells (`shell.tsx`, `outside-shell.tsx`)
// draw it first and wrap the page in `SkipTarget`. Small on purpose: the
// entry chunk carries it (AGENTS.md, "Peso do JavaScript").

const TARGET = 'conteudo'

/** The link, out of sight until the keyboard reaches it. */
export function SkipLink() {
  return (
    <a
      href={`#${TARGET}`}
      className="sr-only z-30 rounded-md bg-raised px-4 py-3 font-ui text-control-m text-brand-ink underline underline-offset-3 focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:min-h-11 focus:outline-2 focus:outline-offset-2 focus:outline-brand-ink"
    >
      {SHELL.skip}
    </a>
  )
}

/** Where the link lands: the page, past the bars. It takes the focus from
 * the link, so the next Tab goes on from there. A page marked `data-fill`
 * (`SessionFrame`) takes the window's height left, so its action bar can
 * sit at the foot on a short page (#1532). */
export function SkipTarget({ children }: { children: ReactNode }) {
  return (
    <div
      id={TARGET}
      tabIndex={-1}
      className="outline-none has-[>[data-fill]]:flex has-[>[data-fill]]:flex-1 has-[>[data-fill]]:flex-col min-[900px]:scroll-mt-16"
    >
      {children}
    </div>
  )
}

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
