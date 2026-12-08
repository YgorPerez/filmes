import { createFileRoute, notFound } from '@tanstack/react-router'
import { readComparePage } from '#/content/stats'
import { UnknownPerson } from '#/ui/person'
import { CompareScreen } from '#/ui/stats-compare'

// Her taste beside another Pessoa's (#622), from a row of her
// Compatibilidade. A slug of no one, or the same Pessoa twice, is a 404.
export const Route = createFileRoute('/_owner/pessoas/$pessoa/comparar/$outra')(
  {
    loader: async ({ params }) => {
      const page = await readComparePage({
        data: { a: params.pessoa, b: params.outra },
      })
      if (page === 'unknown') throw notFound()
      return { page }
    },
    notFoundComponent: UnknownPerson,
    component: CompareRoute,
  },
)

function CompareRoute() {
  const { pessoa } = Route.useParams()
  const { owner } = Route.useRouteContext()
  const { page } = Route.useLoaderData()
  return (
    <CompareScreen
      slug={pessoa}
      own={pessoa === owner.person}
      page={page}
      viewer={owner.person}
    />
  )
}
