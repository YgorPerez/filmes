import { createFileRoute, notFound } from '@tanstack/react-router'
import { readAdjustmentPreview } from '#/content/adjustment-preview'
import { moved, MOVED_TO } from '#/content/moved'
import { personSearch, readProblemParam } from '#/content/person-action'
import { readPersonPage } from '#/content/people'
import { readStremioPanel } from '#/content/stremio-page'
import { PersonScreen, UnknownPerson } from '#/ui/person'
import { StremioSection } from '#/ui/stremio'

// A Pessoa's page. The Dono's own is Meu gosto (`/meu-gosto`), with the
// same query. No Pessoa with the slug is a 404 (#273).
export const Route = createFileRoute('/_owner/pessoas/$pessoa/')({
  staticData: { wide: true },
  validateSearch: personSearch,
  beforeLoad: ({ params, context, location }) => {
    if (params.pessoa === context.owner.person)
      moved(MOVED_TO.myTaste, location.searchStr)
  },
  loader: async ({ params }) => {
    const [page, stremio] = await Promise.all([
      readPersonPage({ data: params.pessoa }),
      readStremioPanel({ data: params.pessoa }),
    ])
    if (page === 'unknown') throw notFound()
    return { page, stremio }
  },
  notFoundComponent: UnknownPerson,
  component: PersonRoute,
})

function PersonRoute() {
  const { pessoa } = Route.useParams()
  const {
    feito,
    erro,
    em,
    campo,
    editar,
    item,
    stremio: said,
  } = Route.useSearch()
  const { page, stremio } = Route.useLoaderData()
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
      stremio={<StremioSection slug={pessoa} panel={stremio} answer={said} />}
      previewAdjustment={(link, level) =>
        readAdjustmentPreview({ data: { person: pessoa, link, level } })
      }
    />
  )
}
