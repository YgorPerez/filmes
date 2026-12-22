import type { ReactNode } from 'react'
import { useLocation, useRouteContext, useRouter } from '@tanstack/react-router'
import { readSearchCovers } from '#/content/film-page'
import { loginBack, signInPath, tabPath } from '#/content/paths'
import type { PushStatus } from '@filmes/engine'
import { SearchCoversProvider } from './film-search'
import { OpenShell } from './shell'
import type { PageShape } from '@filmes/finder/page-shape'
import { PageSkeleton } from './page-skeleton'
import { LoadFailed } from './outside-shell'
import { useVisitorSignIn, VisitorSignIn } from './visitor-sign-in'
import { AppLink } from './ds/button'
import { cx } from './ds/cx'
import { Icon } from './ds/icons'
import { POSTER_SLOT } from './ds/button-class'

// The frame of an open page (#2061, map #2059), a page out of the Dono gate that a visitor reads too: Explorar now,
// Lançamentos and Hoje next. A Dono reads it in the app shell, as under `_owner` (the admin's push strip, the Catálogo
// search's posters); a visitor in the outside shell, whose Entrar, like every action that writes under it
// (`VisitorSignIn`), comes back to the page when the login takes the address back (`loginBack`).

const loadCovers = (films: readonly string[]) =>
  readSearchCovers({ data: films })

/** Entrar for a visitor on the page at `href`: coming back there when the
 * login may (`loginBack`), else plain Entrar. */
const openPageSignIn = (href: string): string | true =>
  loginBack(href) === undefined ? true : signInPath(href)

/** An open page's frame for whoever looks; for a visitor, it says where
 * each action that writes leads (`VisitorSignIn`). */
export function OpenPage({
  alert = null,
  children,
}: {
  alert?: PushStatus | null
  children: ReactNode
}) {
  const { pathname, search, href } = useLocation()
  const { owner } = useRouteContext({ from: '__root__' })
  if (!owner) {
    const signIn = openPageSignIn(href)
    return (
      <VisitorSignIn value={signIn === true ? '/entrar' : signIn}>
        <OpenShell owner={null} path={pathname} signIn={signIn}>
          {children}
        </OpenShell>
      </VisitorSignIn>
    )
  }
  return (
    <SearchCoversProvider value={loadCovers}>
      <OpenShell
        owner={owner}
        path={tabPath(pathname, search, owner.person)}
        alert={alert}
      >
        {children}
      </OpenShell>
    </SearchCoversProvider>
  )
}

/** The open pages a tab leads to, by path, and the shape of each one's
 * skeleton. */
const OPEN_PAGE_SHAPES: Readonly<Record<string, PageShape>> = {
  '/explorar': 'grid',
  '/lancamentos': 'grid',
  '/': 'home',
}

/** An open page's `pendingComponent` (#2710): its skeleton in its frame,
 * for a visitor and a Dono alike. The router shows it only when the page
 * takes longer than a blink and has nothing to show yet; a page seen
 * before opens at once with what it showed. */
export function OpenPagePending() {
  const { pathname } = useLocation()
  return (
    <OpenPage>
      <PageSkeleton shape={OPEN_PAGE_SHAPES[pathname] ?? 'text'} />
    </OpenPage>
  )
}

/** An open page's `errorComponent` (#2710): the error and Tentar de novo,
 * which loads it again, in its frame, so the tab bar stays. */
export function OpenPageFailed() {
  const router = useRouter()
  return (
    <OpenPage>
      <LoadFailed onRetry={() => void router.invalidate()} />
    </OpenPage>
  )
}

/** A visitor's row under a poster of an open page (#2061): Já vi and Quero
 * ver lead to Entrar (`VisitorSignIn`), which comes back to the page. Here, with
 * the frame, so a Dono's Explorar carries none of it. */
export function VisitorRow({ title }: { title: string }) {
  const signIn = useVisitorSignIn() ?? '/entrar'
  return (
    <div className="-mx-1 mt-auto flex items-center pt-1">
      <AppLink
        href={signIn}
        aria-label={`Entre para dizer que já viu ${title}`}
        className={cx(POSTER_SLOT, 'text-fg-2')}
      >
        <Icon name="eye" size={20} />
      </AppLink>
      <AppLink
        href={signIn}
        aria-label={`Entre para pôr ${title} na sua lista`}
        className={cx(POSTER_SLOT, 'ml-auto text-brand-ink')}
      >
        <Icon name="bookmark" size={20} />
      </AppLink>
    </div>
  )
}
