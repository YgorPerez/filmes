import { createFileRoute } from '@tanstack/react-router'
import { pairwiseSearch } from '#/content/paths'
import { PairwiseQuestion, PairwiseSkeleton } from '#/ui/nominate'

// The Perguntas par a par of the Link da Sessão (#181). The parent
// (`participar.tsx`) checked the link and shows this only once a Presente
// is chosen.
export const Route = createFileRoute('/participar/perguntas/')({
  validateSearch: pairwiseSearch,
  loaderDeps: ({ search: { sessao, chave, presente } }) => ({
    sessao,
    chave,
    presente,
  }),
  loader: async ({ deps }) => {
    const { readPairwise } = await import('#/content/session-link')
    return readPairwise({ data: deps })
  },
  // The pair is a Recomendação of its own: its shape while it comes
  // (#1413), never a blank page.
  pendingComponent: PairwiseSkeleton,
  component: PairwiseRoute,
})

function PairwiseRoute() {
  const { participation, home } = Route.useRouteContext()
  const { chave, erro, grupos } = Route.useSearch()
  const page = Route.useLoaderData()
  const selected = participation?.selected
  if (!participation || !selected || !chave || !home) return null
  return (
    <PairwiseQuestion
      page={page}
      link={{
        session: participation.session,
        token: chave,
        person: selected.person,
      }}
      failed={erro === 1}
      kept={grupos === 1}
      back={home}
      owner={participation.owner}
      dona={selected.dono === true}
    />
  )
}
