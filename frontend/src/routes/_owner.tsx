import { CAST_PAGE } from '@filmes/finder/cast-address'
import { Suspense } from 'react'
import {
  createFileRoute,
  Outlet,
  redirect,
  useLocation,
} from '@tanstack/react-router'
import { readSearchCovers } from '#/content/search-covers'
import { adminPushAlert } from '#/content/push-alert'
import { loginBack, tabPath } from '#/content/paths'
import { SearchCoversProvider } from '#/ui/search-covers'
import { AppShell, NotFound } from '#/ui/shell'

// The Dono gate for the pages: every route under `_owner/` needs a Dono
// logged in, and the others go to `/entrar`. Server functions check again on
// their own (`content/owner.ts`): a page gate does not protect them. Every
// page sits in the app shell (`ui/shell.tsx`); an admin also sees there the
// strip of a push that keeps failing; Você's landing reads it too. An address under it that leads
// nowhere (or a page only an admin opens) is the 404 inside the shell.
// Each Catálogo search under it reads its films' posters here (#924). On the
// way to an open page (Explorar, #2061), out of this layout, it stays on the
// screen until that page arrives, with the page's skeleton in its shell.

const loadCovers = (films: readonly string[]) =>
  readSearchCovers({ data: films })
export const Route = createFileRoute('/_owner')({
  beforeLoad: ({ context: { owner }, location }) => {
    if (!owner)
      throw redirect({
        to: '/entrar',
        search: {
          recusa: undefined,
          conta: undefined,
          voltar:
            location.pathname === '/tv' || location.pathname === CAST_PAGE
              ? (loginBack(location.pathname + location.searchStr) ??
                loginBack(location.pathname))
              : (loginBack(location.pathname) ??
                loginBack(location.pathname + location.searchStr + '#tvs') ??
                loginBack(location.pathname + '#membros')),
        },
      })
    return { owner }
  },
  loader: ({ context }) => adminPushAlert(context.owner, context.queryClient),
  component: OwnerLayout,
  notFoundComponent: OwnerNotFound,
})

/** The 404 inside the shell, with the bar and the tabs: the Dono is still
 * in the app (an old link to a page only an admin opens lands here). No
 * place is marked current: the address leads nowhere, and marking the
 * avatar on `/operacoes` would say the page is there. */
function OwnerNotFound() {
  const { owner } = Route.useRouteContext()
  return (
    <AppShell owner={owner} path="" alert={null}>
      <Suspense fallback={null}>
        <NotFound />
      </Suspense>
    </AppShell>
  )
}

function OwnerLayout() {
  const { owner } = Route.useRouteContext()
  const { pathname, search } = useLocation()
  return (
    <SearchCoversProvider value={loadCovers}>
      <AppShell
        owner={owner}
        path={tabPath(pathname, search, owner.person)}
        alert={Route.useLoaderData()}
      >
        <Outlet />
      </AppShell>
    </SearchCoversProvider>
  )
}
