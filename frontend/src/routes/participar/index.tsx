import { createFileRoute } from '@tanstack/react-router'
import { within } from '#/content/form-fields'
import { guestImportPath, guestJoinSearch } from '#/content/guest-link'
import { nominatePath } from '#/content/nominate-address'
import { pairwisePath } from '#/content/pairwise-address'
import { readLinkSeenCheck } from '#/content/session-link'
import { votePath } from '#/content/session-votes-address'
import { GuestTasteInvite } from '#/ui/guest-link'
import { Notice } from '#/ui/kit/status'
import { NominateInvite } from '#/ui/nominate'
import { NOMINATE } from '#/ui/nominate.copy'
import { LinkSeenCheck } from '#/ui/seen-check'
import { reminderLink } from '#/ui/push-client'
import { PushOffer } from '#/ui/push-offer'
import { LinkFilms } from '#/ui/session-link'

const isSeenAnswer = within(['feito', 'erro'] as const)

export const Route = createFileRoute('/participar/')({
  // `vistos`: what her Quem já viu? post did (#543); `indicado`, the film
  // her Indicação just put in (#935).
  validateSearch: (search: Record<string, unknown>) => ({
    ...guestJoinSearch(search),
    vistos: isSeenAnswer(search.vistos) ? search.vistos : undefined,
    indicado:
      typeof search.indicado === 'string' && /^tt\d+$/u.test(search.indicado)
        ? search.indicado
        : undefined,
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
  const nominated = participation.films.find((f) => f.id === search.indicado)
  return (
    <>
      {nominated && <Notice>{NOMINATE.done(nominated.title)}</Notice>}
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
      {/* Quem já viu? after the films and the vote, folded: voting
          comes first (#939). */}
      <LinkSeenCheck
        person={seenCheck}
        link={{ sessao: participation.session, chave: search.chave }}
        answered={search.vistos}
      />
      {remind && <PushOffer link={remind} />}
      <Invites
        participation={participation}
        chave={search.chave}
        person={selected.person}
        guest={selected.guest}
      />
    </>
  )
}

/** What a Presente of the link may add: a film (#506), until Hoje é
 * este, and, as a guest, her own Letterboxd or Trakt (#399). */
function Invites({
  participation,
  chave,
  person,
  guest,
}: {
  participation: { session: string; tonight?: { confirmed: boolean } | null }
  chave: string
  person: string
  guest?: boolean
}) {
  return (
    <>
      {!participation.tonight?.confirmed && (
        <NominateInvite
          href={nominatePath(participation.session, chave, person)}
        />
      )}
      {guest && (
        <GuestTasteInvite
          href={guestImportPath(participation.session, chave, person)}
        />
      )}
    </>
  )
}
