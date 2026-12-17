import type { ReactNode } from 'react'
import { useLocation } from '@tanstack/react-router'
import { readSearchCovers } from '#/content/film-page'
import { loginBack, signInPath, tabPath } from '#/content/paths'
import type { PushStatus } from '@filmes/engine'
import { SearchCoversProvider } from './film-search'
import { OpenShell, type ShellOwner } from './shell'
import { PageSkeleton, type PageShape } from './page-skeleton'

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

/** An open page's frame for whoever looks. */
export function OpenPage({
  owner,
  alert = null,
  children,
}: {
  owner: ShellOwner | null
  alert?: PushStatus | null
  children: ReactNode
}) {
  const { pathname, search, href } = useLocation()
  if (!owner)
    return (
      <OpenShell owner={null} path={pathname} signIn={openPageSignIn(href)}>
        {children}
      </OpenShell>
    )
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
}

/** On the way to an open page (`pathname`), its skeleton; anywhere else,
 * `children`. A Dono's layout (`_owner`) stays on the screen until an open
 * page she taps arrives: it shows the page's skeleton in its own shell
 * meanwhile, so the shell is never on the screen twice. */
export function OpenPageOnItsWay({
  pathname,
  children,
}: {
  pathname: string
  children: ReactNode
}) {
  const shape = OPEN_PAGE_SHAPES[pathname]
  return shape ? <PageSkeleton shape={shape} /> : children
}

/** An open page's `pendingComponent`: for a visitor, its skeleton in the
 * outside shell; for a Dono, nothing, since the page she came from stays
 * until it arrives (`OpenPageOnItsWay`). */
export function OpenPagePending({ owner }: { owner: ShellOwner | null }) {
  const { pathname } = useLocation()
  if (owner) return null
  return (
    <OpenPage owner={null}>
      <OpenPageOnItsWay pathname={pathname}>{null}</OpenPageOnItsWay>
    </OpenPage>
  )
}
