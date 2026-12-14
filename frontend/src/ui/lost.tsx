import { AppLink } from '#/ui/app-link'
import type { ReactNode } from 'react'
import { JOIN_PATH } from '#/content/join-code'
import { buttonClass } from './ds/button-class'
import { LOST } from './lost.copy'

// The pages for an address that leads nowhere (DESIGN.md, Página perdida,
// #268): a 404 and the error of a page that failed to open, in the shop's
// voice, with the way back. Inside the app shell they are only the page;
// outside it (no Dono, or the guest pages) `OutsideShell` (`outside-shell.tsx`)
// adds the raised bar with "filmes" and the footer, and the way in is
// Entrar. Neither says why the address leads nowhere (a page only an admin
// opens is a 404 like any other).

function Page({
  title,
  lead,
  children,
}: {
  title: string
  lead: string
  children: ReactNode
}) {
  return (
    <main className="mx-auto flex w-full max-w-page flex-col gap-6 px-4 py-8">
      <div className="flex flex-col gap-1">
        <h1 className="text-display text-balance font-stretch-condensed">
          {title}
        </h1>
        <p className="max-w-[60ch] text-pretty text-body-m text-fg-2">{lead}</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">{children}</div>
    </main>
  )
}

/** The 404: the one orange "Ir para o início", and Ver Sessões for a Dono.
 * A Sessão that does not exist (`what="session"`) says so; a Casa she is
 * not in (`what="household"`) too, with Ver as Casas. Logged out
 * (`owner={false}`), the way in is Entrar, or a Sessão's code for a guest
 * (#1037), and the lead names no Sessão. */
export function NotFound({
  owner = true,
  what = 'page',
}: {
  owner?: boolean
  what?: 'page' | 'session' | 'household'
}) {
  if (!owner)
    return (
      <Page title={LOST.notFound.title} lead={LOST.notFoundAlone.lead}>
        <AppLink href="/entrar" className={buttonClass()}>
          {LOST.notFoundAlone.signIn}
        </AppLink>
        <AppLink
          href={JOIN_PATH}
          className={buttonClass({ variant: 'secondary' })}
        >
          {LOST.notFoundAlone.joinCode}
        </AppLink>
      </Page>
    )
  const copy = {
    page: LOST.notFound,
    session: LOST.sessionNotFound,
    household: LOST.householdNotFound,
  }[what]
  return (
    <Page title={copy.title} lead={copy.lead}>
      <AppLink href="/" className={buttonClass()}>
        {copy.home}
      </AppLink>
      <AppLink
        href={what === 'household' ? '/casas' : '/sessoes'}
        className={buttonClass({ variant: 'secondary' })}
      >
        {copy.sessions}
      </AppLink>
    </Page>
  )
}

/** A page that failed to open: Tentar de novo loads it again (`onRetry`),
 * and the way home. */
export function LoadFailed({ onRetry }: { onRetry: () => void }) {
  const copy = LOST.error
  return (
    <Page title={copy.title} lead={copy.lead}>
      <button type="button" onClick={onRetry} className={buttonClass()}>
        {copy.retry}
      </button>
      <AppLink href="/" className={buttonClass({ variant: 'secondary' })}>
        {copy.home}
      </AppLink>
    </Page>
  )
}
