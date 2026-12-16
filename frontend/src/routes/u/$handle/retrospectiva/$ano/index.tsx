import { createFileRoute, notFound } from '@tanstack/react-router'
import { PROFILE_HEADERS } from '#/content/owner'
import { publicYearInReviewImagePath } from '#/content/paths'
import { readPublicYearInReviewPage, readSiteOrigin } from '#/content/stats'
import { kindSearch, searchKind, pathYear } from '#/content/stats'
import { yearInReviewTitle } from '#/ui/page-pending'
import { PublicYearInReviewScreen } from '#/ui/stats'
import { PublicNotFound, PublicShell } from '#/ui/shell'
import { pendingShape } from '#/ui/page-pending'

// Her Retrospectiva of a year on her Perfil (#627, map #586), open to
// anyone where the Perfil is. A Perfil she has not for the visitor, or a
// year not offered yet, is the 404. Never indexed, like the Perfil. Its
// share image (#628) is the link's preview (`og:image`).
export const Route = createFileRoute('/u/$handle/retrospectiva/$ano/')({
  validateSearch: (search) => ({ tipo: kindSearch(search.tipo) }),
  loader: async ({ params }) => {
    const year = pathYear(params.ano)
    if (year === null) throw notFound()
    const [page, origin] = await Promise.all([
      readPublicYearInReviewPage({ data: { handle: params.handle, year } }),
      readSiteOrigin(),
    ])
    if (page === 'unknown') throw notFound()
    return { page, year, origin }
  },
  head: ({ loaderData, params }) => {
    const review = loaderData?.page?.review
    const preview =
      loaderData?.origin && review
        ? [
            {
              property: 'og:title',
              content: yearInReviewTitle(review.name, review.year),
            },
            {
              property: 'og:image',
              content: `${loaderData.origin}${publicYearInReviewImagePath(params.handle, review.year, 'og')}`,
            },
            { property: 'og:image:width', content: '1200' },
            { property: 'og:image:height', content: '630' },
            // Over the root's default card (#1994): this image is a PNG.
            { property: 'og:image:type', content: 'image/png' },
            {
              property: 'og:image:alt',
              content: yearInReviewTitle(review.name, review.year),
            },
            { name: 'twitter:card', content: 'summary_large_image' },
          ]
        : []
    return { meta: [{ name: 'robots', content: 'noindex' }, ...preview] }
  },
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
