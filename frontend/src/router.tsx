import { QueryClient } from '@tanstack/react-query'
import { createRouter, useRouter } from '@tanstack/react-router'
import { setupRouterSsrQueryIntegration } from '@tanstack/react-router-ssr-query'
import { arrive } from './ui/came-from'
import { OutsideShell, VisitorNotFound } from './ui/outside-shell'
import { LoadFailed } from './ui/lost-page'
import { pageFailed, watchPage } from './ui/page-failures'
import { watchOpeningsOf } from './ui/page-openings'
import { PageSkeleton } from './ui/page-skeleton'
import { routeTree } from './routeTree.gen'

// The server creates one router per request. An address that leads nowhere
// outside the app shell gets the 404 with its own bar (`_owner` has the one
// inside the shell); a page that fails to open, the error with Tentar de
// novo, which loads it again. Each router has its TanStack Query client
// (#894), in the routes' context: a loader fills it on the server, the page
// arrives with its data, and the browser keeps the client from then on.
export function getRouter() {
  if (!import.meta.env.SSR) arrive()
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
    // What a preload read stays good for a minute, as the Query client's.
    defaultPreload: 'intent',
    defaultPreloadStaleTime: 60_000,
    // A page that takes longer than a blink to open shows its skeleton in
    // the shell (`ui/page-skeleton.tsx`), and keeps it a moment so it does
    // not flash; a page that has none shows the plain one.
    defaultPendingMs: 150,
    defaultPendingMinMs: 200,
    defaultPendingComponent: PageSkeleton,
    // A page seen before opens at once with what it showed, and reads it
    // again behind it (the router's default). Back goes to where it was;
    // another film's page is a new page, not the last one's state.
    scrollRestoration: true,
    defaultRemountDeps: ({ params }) => params,
    defaultNotFoundComponent: () => (
      <OutsideShell>
        <VisitorNotFound />
      </OutsideShell>
    ),
    defaultErrorComponent: Failed,
    defaultOnCatch: pageFailed,
  })
  // The router's first render, as the page hydrates, would scroll to the
  // top: whoever scrolled before it (to tap a link low on the Cartaz) saw
  // the page jump and the tap land elsewhere, and a reload lost the place
  // the browser kept (#984). The page keeps where it is; each navigation
  // after sets this again (`resetScroll`).
  router._scroll.n = false
  if (!import.meta.env.SSR) {
    watchPage(router)
    watchOpeningsOf(router, queryClient)
  }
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
}
