import { createFileRoute, notFound } from '@tanstack/react-router'
import { readAdjustmentPreview } from '#/content/adjustment-preview'
import { moved, MOVED_TO } from '#/content/moved'
import { personSearch, readProblemParam } from '#/content/person-action'
import { readPersonPage, readShows } from '#/content/people'
import { readShowDone, showSearch } from '#/content/show-progress'
import { readStremioPanel } from '#/content/stremio-page'
import { PersonScreen, UnknownPerson } from '#/ui/person'
import { StremioSection } from '#/ui/stremio'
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
    const [page, shows, stremio] = await Promise.all([
      readPersonPage({ data: params.pessoa }),
      readShows({ data: params.pessoa }),
      readStremioPanel({ data: params.pessoa }),
    ])
    if (page === 'unknown') throw notFound()
    return { page, shows, stremio }
  },
  notFoundComponent: UnknownPerson,
  component: PersonRoute,
  pendingComponent: pendingShape('person'),
})

function PersonRoute() {
  const { pessoa } = Route.useParams()
  const search = Route.useSearch()
  const { feito, erro, em, campo, editar, item, stremio: said } = search
  const { page, shows, stremio } = Route.useLoaderData()
  return (
    <PersonScreen
      slug={pessoa}
      page={page}
      notice={feito}
      refusal={erro}
      spot={em}
      problem={readProblemParam(campo)}
      editing={editar}
      saved={item}
      shows={shows}
      showDone={readShowDone(search)}
      stremio={
        <StremioSection
          slug={pessoa}
          name={page?.name}
          panel={stremio}
          answer={said}
        />
      }
      previewAdjustment={(link, level) =>
        readAdjustmentPreview({ data: { person: pessoa, link, level } })
      }
    />
  )
}
