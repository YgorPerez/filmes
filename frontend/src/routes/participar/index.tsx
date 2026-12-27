import type { SeenCheckPerson } from '@filmes/engine'
import { queryOptions, useQuery } from '@tanstack/react-query'
import { createFileRoute, useRouterState } from '@tanstack/react-router'
import { countParam, within } from '#/content/form-fields'
import {
  guestBroughtSearch,
  guestImportPath,
  guestJoinSearch,
  type GuestBrought,
  type SessionLinkSearch,
  votePath,
} from '#/content/paths'
import { nominatePath } from '#/content/catalog-search'
import { pairwisePath } from '#/content/paths'
import { GUEST_IMPORT } from '#/ui/import-status'
import { Notice } from '#/ui/ds/notice'
import { NominateInvite } from '#/ui/nominate'
import { NOMINATE } from '#/ui/gallery-query'
import { LinkSeenCheck } from '#/ui/nominate'
import { reminderLink } from '#/ui/my-taste-queries'
import { PushOffer } from '#/ui/my-data'
import { hasVoted } from '#/ui/request-summary'
import { LinkFilms, type LinkInvites } from '#/ui/session-link'

const isSeenAnswer = within(['feito', 'erro'] as const)

export const Route = createFileRoute('/participar/')({
  // `vistos`: what her Quem já viu? post did (#543), and `saiu`, how many
  // of her films left the list (#1226); `indicado`, the film
  // her Indicação just put in (#935); `trouxe`, what her taste step
  // brought before sending her back here (#1490).
  validateSearch: (search: Record<string, unknown>) => ({
    ...guestJoinSearch(search),
    ...guestBroughtSearch(search),
    vistos: isSeenAnswer(search.vistos) ? search.vistos : undefined,
    saiu: countParam(search.saiu),
    indicado:
      typeof search.indicado === 'string' && /^tt\d+$/u.test(search.indicado)
        ? search.indicado
        : undefined,
  }),
  // Her Quem já viu? is a Recomendação of its own (#1059): the first load
  // and the page before the JavaScript wait for it, on the server, in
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
        ? await (
            await import('#/content/session-link')
          ).readLinkSeenCheck({ data: { sessao, chave, presente } })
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
    queryFn: async () =>
      (await import('#/content/session-link')).readLinkSeenCheck({
        data: { sessao, chave, presente },
      }),
  })

function useLinkSeenCheck(
  search: ReturnType<typeof Route.useSearch>,
  participation: ReturnType<typeof Route.useRouteContext>['participation'],
) {
  const loaded = Route.useLoaderData().seenCheck
  const selected = participation?.selected
  // Once the router is idle: the server computes it on the thread that
  // answers the page's other reads.
  const idle = useRouterState({ select: (state) => state.status === 'idle' })
  const { data: asked, isPending } = useQuery({
    ...linkSeenCheckQuery(search, participation ?? { version: 0 }),
    enabled:
      loaded === undefined &&
      idle &&
      Boolean(selected) &&
      search.vistos !== 'feito',
  })
  return {
    person: loaded ?? asked,
    pending: loaded === undefined && isPending,
  }
}

function SessionLinkFilms() {
  const { participation } = Route.useRouteContext()
  const search = Route.useSearch()
  const seenCheck = useLinkSeenCheck(search, participation)
  const selected = participation?.selected
  if (!participation || !selected || !search.chave) return null
  // Once her Votos are in, or Hoje é este is out (#583).
  const remind = reminderLink(participation, search.chave)
  const nominated = participation.films.find((f) => f.id === search.indicado)
  const invites = invitesOf(
    participation,
    search.chave,
    selected.person,
    selected.guest,
  )
  // Once she voted, the invitations are rows of the "Se quiser" (#1355).
  const voted = hasVoted(participation.films)
  const seenLink = { sessao: participation.session, chave: search.chave }
  const seen = seenSlots(voted, seenCheck.person, {
    link: seenLink,
    answered: search.vistos,
    left: search.saiu,
    // The par a par asks only a Presente with few Notas, as Quem já viu?
    // does: with a question left for her, the card is coming (#3374).
    waiting: seenCheck.pending && participation.questions > 0,
  })
  return (
    <>
      {nominated && <Notice tone="ok">{NOMINATE.done(nominated.title)}</Notice>}
      {search.trouxe && (
        <Notice tone="ok">
          {broughtText(search.trouxe, search.notas ?? 0, search.filmes ?? 0)}
        </Notice>
      )}
      {seen.notice}
      <LinkFilms
        view={participation}
        vote={{
          deck: votePath('votar', search),
          revote: votePath('votar', search, { mudar: true }),
        }}
        invites={invites}
        questions={pairwisePath(
          participation.session,
          search.chave,
          selected.person,
        )}
        seenCheck={seen.seenCheck}
        seenRow={seen.seenRow}
      />
      {remind && <PushOffer link={remind} />}
      {!voted && invites.nominate && (
        <NominateInvite
          href={invites.nominate.href}
          yours={invites.nominate.yours}
        />
      )}
    </>
  )
}

/** What her taste step brought (#1490), on her films. */
const broughtText = (brought: GuestBrought, ratings: number, films: number) =>
  brought === 'saga'
    ? GUEST_IMPORT.sagaDone(films)
    : brought === 'repetido'
      ? GUEST_IMPORT.repeated
      : GUEST_IMPORT.done(ratings, films)

/** Her Quem já viu?: a card over the films before her Votos, then a row
 * of "Se quiser" (#1413); what Pronto did is the page's first notice
 * (#1425), where she lands, not a line by the grid she left. */
function seenSlots(
  voted: boolean,
  person: SeenCheckPerson | null | undefined,
  props: {
    link: { sessao: string; chave: string }
    answered: 'feito' | 'erro' | undefined
    left: number | undefined
    waiting: boolean
  },
) {
  if (props.answered === 'feito')
    return {
      notice: <LinkSeenCheck person={person ?? null} {...props} />,
      seenCheck: null,
      seenRow: null,
    }
  const asRow = voted
  return {
    notice: null,
    seenCheck: asRow ? null : (
      <LinkSeenCheck person={person ?? null} {...props} />
    ),
    seenRow:
      asRow && person && person.films.length > 0 ? (
        <LinkSeenCheck person={person} {...props} row />
      ) : null,
  }
}

/** What a Presente of the link may add: a film (#506), until Hoje é
 * este, and, as a guest, her own Letterboxd or Trakt (#399). */
function invitesOf(
  participation: {
    session: string
    tonight?: { confirmed: boolean } | null
    films: ReadonlyArray<{
      title: string
      nomination?: { yours: boolean }
    }>
  },
  chave: string,
  person: string,
  guest?: boolean,
): LinkInvites {
  const yours = participation.films.find((f) => f.nomination?.yours)?.title
  return {
    nominate: participation.tonight?.confirmed
      ? null
      : {
          href: nominatePath(participation.session, chave, person),
          ...(yours !== undefined && { yours }),
        },
    taste: guest ? guestImportPath(participation.session, chave, person) : null,
  }
}
