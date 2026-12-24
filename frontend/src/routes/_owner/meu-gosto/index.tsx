import { createFileRoute, redirect } from '@tanstack/react-router'
import {
  movedPart,
  myTasteTab,
  myTasteTabParam,
  type MyTasteTab,
} from '#/content/paths'
import { MY_TASTE } from '#/content/paths'
import { MyTastePage } from '#/ui/my-taste-page'
import { loadMyTaste } from '#/ui/my-taste-queries'
import { myTasteSearch } from '#/content/owner'
import { pendingShape } from '#/ui/page-pending'

// Meu gosto, her taste on one page (#2985), and the lists of her Notas and
// her Programas (`?aba=`). An address of the Dados or Conta that were tabs here (an old
// `?aba=dados`, a form that comes back with `?em=nome`) goes on to that
// page, with its query (#1419).

/** The view the query opens: her taste for one that names a page. */
const tabOf = (search: Record<string, unknown>): MyTasteTab => {
  const part = myTasteTab(search)
  return part === 'notas' || part === 'programas' ? part : 'gosto'
}

export const Route = createFileRoute('/_owner/meu-gosto/')({
  validateSearch: (search: Record<string, unknown>) => ({
    ...myTasteSearch(search),
    // The tab, when a link names it (#926), an old name too (#1364).
    aba: myTasteTabParam(search.aba),
  }),
  loaderDeps: ({ search }) => ({
    tab: tabOf(search),
    restaurar: search.restaurar,
  }),
  beforeLoad: ({ location }) => {
    const moved = movedPart(location.searchStr)
    if (moved !== null) throw redirect({ href: moved, statusCode: 301 })
  },
  loader: ({ context, deps, cause }) =>
    loadMyTaste({
      queryClient: context.queryClient,
      person: context.owner.person,
      part: deps.tab,
      restaurar: deps.restaurar,
      switching:
        cause === 'stay' ||
        (cause === 'preload' &&
          typeof window !== 'undefined' &&
          window.location.pathname === MY_TASTE),
    }),
  component: MyTasteRoute,
  pendingComponent: pendingShape('person'),
})

function MyTasteRoute() {
  const { owner } = Route.useRouteContext()
  const search = Route.useSearch()
  return (
    <MyTastePage
      person={owner.person}
      part={tabOf(search)}
      search={search}
      data={Route.useLoaderData()}
    />
  )
}
