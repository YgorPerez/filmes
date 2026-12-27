import { createFileRoute, redirect } from '@tanstack/react-router'
import { pairwisePath } from '#/content/paths'
import { voteSearch } from '#/content/paths'
import { SheetWanted } from '#/ui/household-settings'
import { reminderLink } from '#/ui/my-taste-queries'
import { PushOffer } from '#/ui/my-data'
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
  loader: async ({ deps: { sessao, chave, presente, fora } }) => {
    const { readVoteDeck } = await import('#/content/session-link')
    return readVoteDeck({ data: { sessao, chave, presente, fora } })
  },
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
  // "Queremos ver" on the film sheet, for a Presente of the Session's Casa
  // (#502).
  const wanted =
    participation?.wanted && selected && search.chave && home
      ? {
          list: participation.wanted.list,
          link: {
            session: participation.session,
            token: search.chave,
            person: selected.person,
          },
          back: home,
        }
      : null
  // Right after she sent her Votos (#583).
  const remind = reminderLink(participation, search.chave, {
    sent: search.feito !== undefined && search.erro === undefined,
  })
  return (
    <SheetWanted.Provider value={wanted}>
      <VoteScreen
        deck={Route.useLoaderData()}
        search={search}
        home={home}
        owner={participation?.owner ?? null}
        questions={questions}
        voter={selected ?? null}
      />
      {remind && <PushOffer link={remind} />}
    </SheetWanted.Provider>
  )
}
