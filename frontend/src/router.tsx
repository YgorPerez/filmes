import { QueryClient } from '@tanstack/react-query'
import { createRouter, useRouter } from '@tanstack/react-router'
import { setupRouterSsrQueryIntegration } from '@tanstack/react-router-ssr-query'
import { LoadFailed, NotFound } from './ui/lost'
import { OutsideShell } from './ui/outside-shell'
import { routeTree } from './routeTree.gen'

// The server creates one router per request. An address that leads nowhere
// outside the app shell gets the 404 with its own bar (`_owner` has the one
// inside the shell); a page that fails to open, the error with Tentar de
// novo, which loads it again. Each router has its TanStack Query client
// (#894), in the routes' context: a loader fills it on the server, the page
// arrives with its data, and the browser keeps the client from then on.
export function getRouter() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        // A page the loader just read is not read again as the screen
        // mounts, nor when the tab comes back.
        staleTime: 60_000,
        refetchOnWindowFocus: false,
      },
    },
  })
  const router = createRouter({
    routeTree,
    context: { queryClient },
    defaultPreload: 'intent',
    defaultNotFoundComponent: () => (
      <OutsideShell>
        <NotFound owner={false} />
      </OutsideShell>
    ),
    defaultErrorComponent: Failed,
  })
  // The router's first render, as the page hydrates, would scroll to the
  // top: whoever scrolled before it (to tap a link low on the Cartaz) saw
  // the page jump and the tap land elsewhere, and a reload lost the place
  // the browser kept (#984). The page keeps where it is; each navigation
  // after sets this again (`resetScroll`).
  router._scroll.n = false
  setupRouterSsrQueryIntegration({ router, queryClient })
  return router
}

function Failed() {
  const router = useRouter()
  return <LoadFailed onRetry={() => void router.invalidate()} />
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>
  }
  interface StaticDataRouteOption {
    /** The page's column is 1040px from 900px: the shell's bar and footer
     * take its width (`AppShell`'s `wide`). */
    wide?: boolean
    /** The page has a Catálogo search of its own (Dar notas, the Diário,
     * Buscar): the shell's bar leaves its search box out (#923). */
    ownSearch?: boolean
  }
}
