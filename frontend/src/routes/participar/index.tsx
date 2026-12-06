import { createFileRoute } from '@tanstack/react-router'
import { guestImportPath } from '#/content/guest-link'
import { pairwisePath } from '#/content/pairwise-address'
import { votePath } from '#/content/session-votes-address'
import { GuestTasteInvite } from '#/ui/guest-link'
import { PushOffer } from '#/ui/push-offer'
import { LinkFilms } from '#/ui/session-link'

export const Route = createFileRoute('/participar/')({
  component: SessionLinkFilms,
})

function SessionLinkFilms() {
  const { participation } = Route.useRouteContext()
  const search = Route.useSearch()
  const selected = participation?.selected
  if (!participation || !selected || !search.chave) return null
  const { films } = participation
  // Once her Votos are in, or Hoje é este is out (#583).
  const remind =
    participation.tonight !== undefined ||
    (films.length > 0 && films.every((f) => f.mine !== null))
  return (
    <>
      <LinkFilms
        view={participation}
        vote={{
          deck: votePath('votar', search),
          revote: votePath('votar', search, { mudar: true }),
        }}
        questions={pairwisePath(
          participation.session,
          search.chave,
          selected.person,
        )}
      />
      {remind && (
        <PushOffer
          link={{
            sessao: participation.session,
            chave: search.chave,
            presente: selected.person,
          }}
        />
      )}
      {/* A guest brings her own Letterboxd or Trakt (#399). */}
      {selected.guest && (
        <GuestTasteInvite
          href={guestImportPath(
            participation.session,
            search.chave,
            selected.person,
          )}
        />
      )}
    </>
  )
}
