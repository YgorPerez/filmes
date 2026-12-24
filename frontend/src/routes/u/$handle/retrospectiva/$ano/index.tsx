import { createFileRoute, notFound } from '@tanstack/react-router'
import { PROFILE_HEADERS } from '#/content/owner'
import { readPublicYearInReviewPage } from '#/content/stats'
import { pathYear } from '#/content/stats'
import { kindSearch, searchKind } from '#/content/stats-search'
import { PublicYearInReviewScreen } from '#/ui/stats-review'
import { PublicNotFound, PublicShell } from '#/ui/shell'
import { pendingShape } from '#/ui/page-pending'
import { noindexPreviewHead } from '#/ui/route-head'
import { yearReviewPreviewMeta } from '#/ui/history-preview'

// Her Retrospectiva of a year on her Perfil (#627, map #586), open to
// anyone where the Perfil is. A Perfil she has not for the visitor, or a
// year not offered yet, is the 404. Never indexed, like the Perfil. Its
// share image (#628) is the link's preview (`og:image`).
export const Route = createFileRoute('/u/$handle/retrospectiva/$ano/')({
  validateSearch: (search) => ({ tipo: kindSearch(search.tipo) }),
  loaderDeps: ({ search }) => ({ kind: searchKind(search.tipo) }),
  loader: async ({ params, deps, context }) => {
    const year = pathYear(params.ano)
    if (year === null) throw notFound()
    const page = await readPublicYearInReviewPage({
      data: {
        handle: params.handle,
        year,
        kind: deps.kind,
        whole: import.meta.env.SSR,
      },
    })
    if (page === 'unknown') throw notFound()
    // Its link preview (#2000): its own PNG (#628), with the description,
    // the url and the alt, of the kind the address names (#3324).
    const meta = page
      ? yearReviewPreviewMeta(
          context.origin,
          page.review,
          deps.kind,
          page.opening.values,
        )
      : []
    return { page, year, meta }
  },
  head: noindexPreviewHead,
  headers: () => PROFILE_HEADERS,
  notFoundComponent: PublicYearInReviewNotFound,
  component: PublicYearInReviewRoute,
  pendingComponent: pendingShape('stats'),
})

function PublicYearInReviewNotFound() {
  return <PublicNotFound owner={Route.useRouteContext().owner} />
}

function PublicYearInReviewRoute() {
  const { owner } = Route.useRouteContext()
  const { handle } = Route.useParams()
  const { page, year } = Route.useLoaderData()
  const kind = searchKind(Route.useSearch().tipo)
  return (
    <PublicShell owner={owner} handle={handle}>
      <PublicYearInReviewScreen
        handle={handle}
        year={year}
        page={page}
        kind={kind}
      />
    </PublicShell>
  )
}
