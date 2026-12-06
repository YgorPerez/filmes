import type { QueryClient } from '@tanstack/react-query'
import {
  createRootRouteWithContext,
  HeadContent,
  Outlet,
  Scripts,
  useLocation,
} from '@tanstack/react-router'
import css from '../styles.css?url'
// The tab's icon: the orange price sticker on the black case (DESIGN.md,
// Barra do topo), so no request for `/favicon.ico` goes unanswered.
import icon from '#/ui/favicon.svg?url'
import { readOwner } from '#/content/owner'
import { NotFound } from '#/ui/lost'
import { useServiceWorker } from '#/ui/service-worker'
import { AppShell, OutsideShell } from '#/ui/shell'
import { titleOf } from '#/ui/page-title'

/** What every route reads from the router's context. */
export interface RouterContext {
  /** TanStack Query's client of this router (#894). */
  readonly queryClient: QueryClient
}

export const Route = createRootRouteWithContext<RouterContext>()({
  // Who is logged in, once per navigation: the Dono gate (`_owner.tsx`),
  // `/entrar` and the 404 read it from the context.
  beforeLoad: async () => ({ owner: await readOwner() }),
  // Each page's title, from the deepest match (`ui/page-title.ts`); an
  // address that leads nowhere is "Página não encontrada".
  head: ({ matches }) => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: titleOf(matches) },
    ],
    // The self-hosted fonts (`platform/fonts.ts`), the same file the MCP
    // Apps view links from the app's origin.
    links: [
      { rel: 'stylesheet', href: '/fonts/fonts.css' },
      { rel: 'stylesheet', href: css },
      { rel: 'icon', type: 'image/svg+xml', href: icon },
      { rel: 'manifest', href: '/manifest.webmanifest' },
      { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' },
    ],
  }),
  component: Root,
  notFoundComponent: RootNotFound,
})

/** An address no route has: inside the app shell for a Dono, and with the
 * bar and Entrar for anyone else. */
function RootNotFound() {
  const { owner } = Route.useRouteContext()
  const { pathname } = useLocation()
  if (!owner)
    return (
      <OutsideShell>
        <NotFound owner={false} />
      </OutsideShell>
    )
  return (
    <AppShell owner={owner} path={pathname} alert={null}>
      <NotFound />
    </AppShell>
  )
}

function Root() {
  useServiceWorker()
  return (
    <html lang="pt-BR">
      <head>
        <HeadContent />
      </head>
      <body>
        <Outlet />
        <Scripts />
      </body>
    </html>
  )
}
