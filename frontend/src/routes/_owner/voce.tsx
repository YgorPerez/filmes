import { readYou } from '#/content/profile-reads'
import { createFileRoute, redirect } from '@tanstack/react-router'
import { statsPath, yearInReviewPath } from '#/content/paths'
import { facesQuery, siteMenu } from '#/ui/site-profile-menu'
import { toWatchQuery } from '#/ui/to-watch-queries'
import { OwnToWatchRow } from '#/ui/to-watch-row'
import { YouLanding } from '#/ui/you-landing'
import { pendingShape } from '#/ui/page-pending'

// Você's landing (#987, #2972): who watches and the faces of the Casa (#3685), her pages and Sair.
// `?abrir=retrospectiva`, the app's link, goes on to her latest one.
export const Route = createFileRoute('/_owner/voce')({
  validateSearch: (search) => ({
    abrir: search.abrir === 'retrospectiva' ? 'retrospectiva' : undefined,
  }),
  loaderDeps: ({ search }) => ({ review: !!search.abrir }),
  loader: async ({ deps, context: { queryClient } }) => {
    // Faces that did not come leave the page whole: it asks for them again.
    const [page] = await Promise.all([
      readYou(),
      queryClient.prefetchQuery(facesQuery),
      // Without it, the way to Para ver alone, and the page itself says why.
      queryClient.prefetchInfiniteQuery(toWatchQuery()),
    ])
    if (deps.review && page.year)
      throw redirect({
        href: yearInReviewPath(page.person, page.year),
        replace: true,
      })
    return page
  },
  component: YouRoute,
  pendingComponent: pendingShape('person'),
})

function YouRoute() {
  const me = Route.useRouteContext().owner
  const page = Route.useLoaderData()
  return (
    <YouLanding
      key={me.person}
      avatar={page.person === me.person ? page.avatar : undefined}
      profile={page.person === me.person && page.visibility !== null}
      name={me.name}
      email={me.email}
      handle={me.person}
      stats={statsPath(me.person)}
      toWatch={<OwnToWatchRow />}
      casa={me.casa}
      menu={siteMenu(me)}
    />
  )
}
