import { createFileRoute, notFound } from '@tanstack/react-router'
import { PROFILE_HEADERS } from '#/content/profile'
import { readPublicYearInReviewPage } from '#/content/public-stats'
import { pathYear } from '#/content/year-in-review'
import { PublicYearInReviewScreen } from '#/ui/public-year-in-review'
import { PublicNotFound, PublicShell } from '#/ui/shell'

// Her Retrospectiva of a year on her Perfil (#627, map #586), open to
// anyone where the Perfil is. A Perfil she has not for the visitor, or a
// year not offered yet, is the 404. Never indexed, like the Perfil.
export const Route = createFileRoute('/u/$handle/retrospectiva/$ano')({
  loader: async ({ params }) => {
    const year = pathYear(params.ano)
    if (year === null) throw notFound()
    const page = await readPublicYearInReviewPage({
      data: { handle: params.handle, year },
    })
    if (page === 'unknown') throw notFound()
    return { page, year }
  },
  head: () => ({ meta: [{ name: 'robots', content: 'noindex' }] }),
  headers: () => PROFILE_HEADERS,
  notFoundComponent: PublicYearInReviewNotFound,
  component: PublicYearInReviewRoute,
})

function PublicYearInReviewNotFound() {
  return <PublicNotFound owner={Route.useRouteContext().owner} />
}

function PublicYearInReviewRoute() {
  const { owner } = Route.useRouteContext()
  const { handle } = Route.useParams()
  const { page, year } = Route.useLoaderData()
  return (
    <PublicShell owner={owner}>
      <PublicYearInReviewScreen handle={handle} year={year} page={page} />
    </PublicShell>
  )
}
