import { createFileRoute } from '@tanstack/react-router'
import { guestImportPath } from '#/content/guest-link'
import { nominatePath } from '#/content/nominate-address'
import { pairwisePath } from '#/content/pairwise-address'
import { votePath } from '#/content/session-votes-address'
import { GuestTasteInvite } from '#/ui/guest-link'
import { NominateInvite } from '#/ui/nominate'
import { reminderLink } from '#/ui/push-client'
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
  // Once her Votos are in, or Hoje é este is out (#583).
  const remind = reminderLink(participation, search.chave)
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
      {/* Any Presente puts a film forward (#506), until Hoje é este. */}
      {!participation.tonight?.confirmed && (
        <NominateInvite
          href={nominatePath(
            participation.session,
            search.chave,
            selected.person,
          )}
        />
      )}
      {remind && <PushOffer link={remind} />}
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
