import { createFileRoute, redirect } from '@tanstack/react-router'
import { pairwisePath } from '#/content/pairwise-address'
import { readVoteDeck } from '#/content/session-link'
import { voteSearch } from '#/content/session-votes-address'
import { PushOffer } from '#/ui/push-offer'
import { VoteScreen } from '#/ui/session-votes'

// The group swipe (#182): the chosen Presente votes on the films of the
// screen she has not voted on yet.
export const Route = createFileRoute('/participar/votar')({
  validateSearch: voteSearch,
  loaderDeps: ({ search: { sessao, chave, presente, feito, erro, fora } }) => ({
    sessao,
    chave,
    presente,
    feito,
    erro,
    fora,
  }),
  // Hoje é este closed the Votos (#398): the link's film list says so.
  beforeLoad: ({ context: { participation, home } }) => {
    if (participation?.tonight?.confirmed && home)
      throw redirect({ href: home })
  },
  loader: ({ deps: { sessao, chave, presente, fora } }) =>
    readVoteDeck({ data: { sessao, chave, presente, fora } }),
  component: VoteRoute,
})

function VoteRoute() {
  const { participation, home } = Route.useRouteContext()
  const search = Route.useSearch()
  const questions =
    participation?.selected && participation.questions > 0 && search.chave
      ? pairwisePath(
          participation.session,
          search.chave,
          participation.selected.person,
        )
      : null
  const selected = participation?.selected
  // Right after she sent her Votos (#583).
  const remind = search.feito && !search.erro && selected && search.chave
  return (
    <>
      <VoteScreen
        deck={Route.useLoaderData()}
        search={search}
        home={home}
        owner={participation?.owner ?? null}
        questions={questions}
        voter={participation?.selected ?? null}
      />
      {remind && participation && search.chave && (
        <PushOffer
          link={{
            sessao: participation.session,
            chave: search.chave,
            presente: selected.person,
          }}
        />
      )}
    </>
  )
}
