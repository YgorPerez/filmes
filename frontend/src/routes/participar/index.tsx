import { createFileRoute } from '@tanstack/react-router'
import { guestImportPath } from '#/content/guest-link'
import { nominatePath } from '#/content/nominate-address'
import { pairwisePath } from '#/content/pairwise-address'
import { votePath } from '#/content/session-votes-address'
import { GuestTasteInvite } from '#/ui/guest-link'
import { NominateInvite } from '#/ui/nominate'
import { LinkFilms } from '#/ui/session-link'

export const Route = createFileRoute('/participar/')({
  component: SessionLinkFilms,
})

function SessionLinkFilms() {
  const { participation } = Route.useRouteContext()
  const search = Route.useSearch()
  const selected = participation?.selected
  if (!participation || !selected || !search.chave) return null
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
