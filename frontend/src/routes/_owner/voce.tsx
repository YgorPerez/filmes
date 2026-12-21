import { readYou } from '#/content/owner'
import { createFileRoute, getRouteApi, redirect } from '@tanstack/react-router'
import { statsPath, yearInReviewPath } from '#/content/paths'
import { YouLanding } from '#/ui/you-landing'
import { pendingShape } from '#/ui/page-pending'

// Você's landing (#987): who is logged in, her taste, her record, her
// account and devices, Operações for an admin (saying so while the push
// keeps failing), and Sair.
export const Route = createFileRoute('/_owner/voce')({
  validateSearch: (search) => ({
    abrir: search.abrir === 'retrospectiva' ? 'retrospectiva' : undefined,
  }),
  loaderDeps: ({ search }) => ({ review: !!search.abrir }),
  loader: async ({ deps }) => {
    const page = await readYou()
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

const owner = getRouteApi('/_owner')

function YouRoute() {
  const me = Route.useRouteContext().owner
  const page = Route.useLoaderData()
  return (
    <YouLanding
      key={me.person}
      avatar={page.person === me.person ? page.avatar : undefined}
      visibility={page.person === me.person ? page.visibility : null}
      review={page.year ? yearInReviewPath(me.person, page.year) : null}
      name={me.name}
      email={me.email}
      handle={me.person}
      stats={statsPath(me.person)}
      admin={me.admin}
      pushFailing={owner.useLoaderData() !== null}
    />
  )
}
