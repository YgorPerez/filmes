import { createFileRoute, notFound } from '@tanstack/react-router'
import { moved, MOVED_TO } from '#/content/paths'
import { personSearch, readProblemParam } from '#/content/person-search'
import { showSearch } from '#/content/show-search'
import { readPersonPage, readShows } from '#/content/people'
import { readShowDone } from '#/content/person-action'
import { PersonScreen, UnknownPerson } from '#/ui/people'
import { pendingShape } from '#/ui/page-pending'

// A Pessoa's page. The Dono's own is Meu gosto (`/meu-gosto`), with the
// same query. No Pessoa with the slug is a 404 (#273).
export const Route = createFileRoute('/_owner/pessoas/$pessoa/')({
  validateSearch: (search: Record<string, unknown>) => ({
    ...personSearch(search),
    ...showSearch(search),
  }),
  beforeLoad: ({ params, context, location }) => {
    if (params.pessoa === context.owner.person)
      moved(MOVED_TO.myTaste, location.searchStr)
  },
  loader: async ({ params }) => {
    const [page, shows] = await Promise.all([
      readPersonPage({ data: params.pessoa }),
      readShows({ data: params.pessoa }),
    ])
    if (page === 'unknown') throw notFound()
    return { page, shows }
  },
  notFoundComponent: UnknownPerson,
  component: PersonRoute,
  pendingComponent: pendingShape('person'),
})

function PersonRoute() {
  const { pessoa } = Route.useParams()
  const search = Route.useSearch()
  const { feito, erro, em, campo, item } = search
  const { page, shows } = Route.useLoaderData()
  return (
    <PersonScreen
      slug={pessoa}
      page={page}
      notice={feito}
      refusal={erro}
      spot={em}
      problem={readProblemParam(campo)}
      saved={item}
      shows={shows}
      showDone={readShowDone(search)}
    />
  )
}
