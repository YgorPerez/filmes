import { createFileRoute } from '@tanstack/react-router'
import { within } from '#/content/form-fields'
import { guestImportPath, guestJoinSearch } from '#/content/guest-link'
import { nominatePath } from '#/content/nominate-address'
import { pairwisePath } from '#/content/pairwise-address'
import { readLinkSeenCheck } from '#/content/session-link'
import { votePath } from '#/content/session-votes-address'
import { GuestTasteInvite } from '#/ui/guest-link'
import { LinkSeenCheck } from '#/ui/seen-check'
import { NominateInvite } from '#/ui/nominate'
import { reminderLink } from '#/ui/push-client'
import { PushOffer } from '#/ui/push-offer'
import { LinkFilms } from '#/ui/session-link'

const isSeenAnswer = within(['feito', 'erro'] as const)

export const Route = createFileRoute('/participar/')({
  // `vistos`: what her Quem já viu? post did (#543).
  validateSearch: (search: Record<string, unknown>) => ({
    ...guestJoinSearch(search),
    vistos: isSeenAnswer(search.vistos) ? search.vistos : undefined,
  }),
  loaderDeps: ({ search: { sessao, chave, presente, vistos } }) => ({
    sessao,
    chave,
    presente,
    vistos,
  }),
  // Once she pressed Pronto, the grid waits for the next visit.
  loader: async ({ deps: { vistos, ...link } }) => ({
    seenCheck:
      vistos === 'feito' ? null : await readLinkSeenCheck({ data: link }),
  }),
  component: SessionLinkFilms,
})

function SessionLinkFilms() {
  const { participation } = Route.useRouteContext()
  const search = Route.useSearch()
  const { seenCheck } = Route.useLoaderData()
  const selected = participation?.selected
  if (!participation || !selected || !search.chave) return null
  // Once her Votos are in, or Hoje é este is out (#583).
  const remind = reminderLink(participation, search.chave)
  return (
    <>
      <LinkSeenCheck
        person={seenCheck}
        link={{ sessao: participation.session, chave: search.chave }}
        answered={search.vistos}
      />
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
