import { createFileRoute } from '@tanstack/react-router'
import { nominateSearch } from '#/content/nominate-address'
import { readNominateSearch } from '#/content/session-link'
import { NominatePage } from '#/ui/nominate'

// The Indicação of the Link da Sessão (#506). The parent
// (`participar.tsx`) checked the link and shows this only once a Presente
// is chosen.
export const Route = createFileRoute('/participar/indicar/')({
  validateSearch: nominateSearch,
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => readNominateSearch({ data: deps }),
  component: NominateRoute,
})

function NominateRoute() {
  const { participation, home } = Route.useRouteContext()
  const { chave, buscar, recusa, erro } = Route.useSearch()
  const answer = Route.useLoaderData()
  const selected = participation?.selected
  if (!participation || !selected || !chave || !home) return null
  return (
    <NominatePage
      link={{
        session: participation.session,
        token: chave,
        person: selected.person,
      }}
      query={buscar ?? ''}
      answer={answer}
      refusal={recusa ?? null}
      failed={erro === 1}
      back={home}
    />
  )
}
