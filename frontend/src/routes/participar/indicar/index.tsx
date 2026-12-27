import { createFileRoute } from '@tanstack/react-router'
import { nominateSearch } from '#/content/catalog-search'
import { readNominateCheck } from '#/content/sessions'
import { NominatePage } from '#/ui/nominate'

// The Indicação of the Link da Sessão (#506). The parent
// (`participar.tsx`) checked the link and shows this only once a Presente
// is chosen.
export const Route = createFileRoute('/participar/indicar/')({
  validateSearch: nominateSearch,
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const { readNominateSearch } = await import('#/content/session-link')
    const answer = await readNominateSearch({ data: deps })
    // The films that would not enter say why before the JavaScript too.
    const films =
      answer && 'found' in answer ? answer.found.films.map((f) => f.id) : []
    const refusals =
      films.length === 0
        ? {}
        : await readNominateCheck({ data: { ...deps, filmes: films } })
    return { answer, refusals }
  },
  component: NominateRoute,
})

function NominateRoute() {
  const { participation, home } = Route.useRouteContext()
  const { chave, buscar, recusa, erro } = Route.useSearch()
  const { answer, refusals } = Route.useLoaderData()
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
      refusals={refusals}
      yours={
        participation.films.find((film) => film.nomination?.yours)?.id ?? null
      }
      refusal={recusa ?? null}
      failed={erro === 1}
      back={home}
    />
  )
}
