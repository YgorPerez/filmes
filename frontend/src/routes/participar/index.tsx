import { queryOptions, useQuery } from '@tanstack/react-query'
import { createFileRoute, useRouterState } from '@tanstack/react-router'
import { within } from '#/content/form-fields'
import { guestImportPath, guestJoinSearch } from '#/content/guest-link'
import { readLinkSeenCheck } from '#/content/session-link'
import type { SessionLinkSearch } from '#/content/session-link-address'
import { nominatePath } from '#/content/nominate-address'
import { pairwisePath } from '#/content/pairwise-address'
import { votePath } from '#/content/session-votes-address'
import { GuestTasteInvite } from '#/ui/guest-link'
import { Notice } from '#/ui/ds/notice'
import { NominateInvite } from '#/ui/nominate'
import { NOMINATE } from '#/ui/nominate.copy'
import { LinkSeenCheck } from '#/ui/seen-check'
import { reminderLink } from '#/ui/push-client'
import { PushOffer } from '#/ui/push-offer'
import { LinkFilms } from '#/ui/session-link'

const isSeenAnswer = within(['feito', 'erro'] as const)

/** A count from the address, or nothing when it is not one. */
const leftCount = (value: unknown): number | undefined => {
  const n =
    typeof value === 'string' && /^\d+$/u.test(value) ? Number(value) : value
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 ? n : undefined
}

export const Route = createFileRoute('/participar/')({
  // `vistos`: what her Quem já viu? post did (#543), and `saiu`, how many
  // of her films left the list (#1226); `indicado`, the film
  // her Indicação just put in (#935).
  validateSearch: (search: Record<string, unknown>) => ({
    ...guestJoinSearch(search),
    vistos: isSeenAnswer(search.vistos) ? search.vistos : undefined,
    saiu: leftCount(search.saiu),
    indicado:
      typeof search.indicado === 'string' && /^tt\d+$/u.test(search.indicado)
        ? search.indicado
        : undefined,
  }),
  // Her Quem já viu? is a Recomendação of its own (#1059): the first load
  // and the page without the JavaScript wait for it, on the server, in
  // the loader's data, there at hydration; in the
  // browser, a tap on her name shows her films first, and the screen asks
  // for it once the page is in. Once she pressed Pronto, the grid waits
  // for the next visit.
  loader: async ({ context: { participation }, location }) => {
    const { vistos, sessao, chave, presente } =
      location.search as SessionLinkSearch & { vistos?: unknown }
    const seenCheck =
      typeof window === 'undefined' &&
      participation?.selected &&
      vistos !== 'feito'
        ? await readLinkSeenCheck({ data: { sessao, chave, presente } })
        : undefined
    return { seenCheck }
  },
  component: SessionLinkFilms,
})

/** The chosen Presente's Quem já viu? at the link's version: a new
 * version asks again. */
const linkSeenCheckQuery = (
  { sessao, chave, presente }: SessionLinkSearch,
  { version }: { version: number },
) =>
  queryOptions({
    queryKey: [
      'participar',
      'quem-ja-viu',
      { sessao, chave, presente },
      version,
    ],
    queryFn: () => readLinkSeenCheck({ data: { sessao, chave, presente } }),
  })

function SessionLinkFilms() {
  const { participation } = Route.useRouteContext()
  const search = Route.useSearch()
  const loaded = Route.useLoaderData().seenCheck
  const selected = participation?.selected
  // Once the router is idle: the server computes it on the thread that
  // answers the page's other reads.
  const idle = useRouterState({ select: (state) => state.status === 'idle' })
  const asked = useQuery({
    ...linkSeenCheckQuery(search, participation ?? { version: 0 }),
    enabled:
      loaded === undefined &&
      idle &&
      Boolean(selected) &&
      search.vistos !== 'feito',
  }).data
  const seenCheck = loaded ?? asked
  if (!participation || !selected || !search.chave) return null
  // Once her Votos are in, or Hoje é este is out (#583).
  const remind = reminderLink(participation, search.chave)
  const nominated = participation.films.find((f) => f.id === search.indicado)
  return (
    <>
      {nominated && <Notice tone="ok">{NOMINATE.done(nominated.title)}</Notice>}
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
        seenCheck={
          <LinkSeenCheck
            person={seenCheck ?? null}
            link={{ sessao: participation.session, chave: search.chave }}
            answered={search.vistos}
            left={search.saiu}
          />
        }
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
