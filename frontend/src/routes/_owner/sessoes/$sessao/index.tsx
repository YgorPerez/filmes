import { readFailed } from '@filmes/finder/failure-report'
import { siteFetch } from '@filmes/finder/web-profile'
import {
  phoneVotesMutation,
  tonightMutation,
} from '#/content/session-mutations'

import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { createFileRoute, notFound, useRouter } from '@tanstack/react-router'
import { useEffect, useEffectEvent, useLayoutEffect, useState } from 'react'
import { isNoteToken, isReplyRefusal, isSessionNotice } from '#/content/owner'
import { within } from '#/content/form-fields'
import {
  readPhoneDeal,
  readRequestOptions,
  readSessionPage,
} from '#/content/sessions'
import { surpriseParam } from '#/content/session-request'
import { readCinemaMatches } from '#/content/cinema-matches'
import { CinemaMatches } from '#/ui/cinema-matches'
import { CardWanted } from '#/ui/household-settings'
import { NotFound } from '#/ui/not-found'
import { SessionAttendees } from '#/ui/session-link'
import { SessionScreen, type Surprise } from '#/ui/sessions'
import { sessionNoteQuery, surpriseQuery } from '#/ui/my-taste-queries'
import { pendingShape } from '#/ui/page-pending'
import {
  forgetPhoneAsk,
  onOpenVoting,
  phoneAsked,
  savedVoting,
  keptPhone,
  savedTurnsOf,
  type SavedTurns,
} from '#/ui/vote-sides'
import { PhoneSwipe, type PhonePost } from '#/ui/session-votes'

const isAttendeeEditRefusal = within(['vazio', 'falha'] as const)

export const Route = createFileRoute('/_owner/sessoes/$sessao/')({
  validateSearch: (search) => ({
    feito: isSessionNotice(search.feito) ? search.feito : undefined,
    erro: isReplyRefusal(search.erro) ? search.erro : undefined,
    nota: isNoteToken(search.nota) ? search.nota : undefined,
    // The version her reply answered (#1092).
    desde: versionParam(search.desde),
    palavra: wordsParam(search.palavra),
    // The ones it read as a list filter, for Editar o pedido (#1221).
    filtro: wordsParam(search.filtro),
    // What those filters take out, when they only exclude (#1411).
    tirar: wordsParam(search.tirar),
    editar: search.editar === 'presentes' ? ('presentes' as const) : undefined,
    // Hoje é este from the Votos so far (#398).
    sugestao: search.sugestao === 'sim' ? ('sim' as const) : undefined,
    // Surpreenda-me: `sim`, or the films drawn so far (#652).
    surpresa:
      typeof search.surpresa === 'string' && surpriseParam(search.surpresa)
        ? search.surpresa
        : undefined,
    erroPresentes: isAttendeeEditRefusal(search.erroPresentes)
      ? search.erroPresentes
      : undefined,
  }),
  // `nota` and `surpresa` are no deps: a reply that lands here with its
  // note, or a draw, changes only them, and the Cartaz stays on screen
  // while the screen reads them (`session-queries.ts`, #1041).
  loaderDeps: ({ search }) => ({ editar: search.editar }),
  // A post loads the page again itself, once (`useMutationSubmit`). A Sessão
  // that does not exist is the 404 (status and page), not a page that
  // says so.
  loader: async ({ params, deps, location, context: { queryClient } }) => {
    const { nota, surpresa } = location.search as {
      nota?: string
      surpresa?: string
    }
    const [page] = await Promise.all([
      readSessionPage({ data: { session: params.sessao } }),
      // The first load and the page before the JavaScript have them
      // from here; later the screen asks.
      nota ? queryClient.prefetchQuery(sessionNoteQuery(nota)) : null,
      surpresa
        ? queryClient.prefetchQuery(surpriseQuery(params.sessao, surpresa))
        : null,
    ])
    if (page === 'unknown') throw notFound()
    const editing = deps.editar && page?.session.attendees.some((a) => a.owner)
    const options = editing ? await readRequestOptions() : null
    // The Lista da Casa each card toggles (#502), folded into `readSessionPage`.
    const wanted = page?.wanted ?? []
    return {
      page,
      editing,
      people: options?.people ?? null,
      wanted,
    }
  },
  component: SessionRoute,
  pendingComponent: pendingShape('list'),
  notFoundComponent: () => <NotFound what="session" />,
})

/** A version number (`?desde=`), or nothing. */
function versionParam(value: unknown): number | undefined {
  const version = Number(value)
  return Number.isSafeInteger(version) && version > 0 ? version : undefined
}

/** The acrescentar's words the reading did not take (`?palavra=`, one
 * per run), short and few. */
function wordsParam(value: unknown): string[] | undefined {
  const all = (Array.isArray(value) ? value : [value]).filter(
    (word): word is string => typeof word === 'string' && word.length <= 200,
  )
  return all.length > 0 ? all.slice(0, 10) : undefined
}

/** The page with the note of `?nota=` (its warnings and acrescentar). */
function useNoted(page: SessionPageData, token: string | undefined) {
  const note = useQuery({
    ...sessionNoteQuery(token ?? ''),
    enabled: token !== undefined,
  }).data
  if (!note || !page || page === 'unknown') return page
  return {
    ...page,
    warnings: [...new Set([...note.warnings, ...page.warnings])],
    addition: note.addition,
    ...(note.reading && { reading: note.reading }),
  }
}

type SessionPageData = Awaited<ReturnType<typeof readSessionPage>>

/** The page with the version her reply answered (`?desde=`, #1092). */
function withSince(page: SessionPageData, since?: number) {
  if (since === undefined || !page || page === 'unknown') return page
  return { ...page, since }
}

/** The film of `?surpresa=`: the last draw stays while "Outro" draws the
 * next (`drawing`), and the first shows the sheet drawing at once. */
function useSurprise(
  session: string,
  param: string | undefined,
  open: boolean,
): Surprise | null {
  const drawn = useQuery({
    ...surpriseQuery(session, param ?? ''),
    enabled: param !== undefined && open,
    placeholderData: keepPreviousData,
  })
  if (param === undefined || !open) return null
  if (drawn.isPlaceholderData)
    return drawn.data ? { ...drawn.data, drawing: true } : null
  if (drawn.isSuccess) return drawn.data
  return drawn.isError ? null : { after: [], draw: null, drawing: true }
}

function useCinemaMatches(page: SessionPageData, editing: boolean | undefined) {
  const owner = Route.useRouteContext().owner
  const shelf = page && page !== 'unknown' ? page.billboard : null
  const listings = useQuery({
    queryKey: ['cinema-matches'],
    queryFn: () => readCinemaMatches().catch(readFailed),
    enabled:
      !owner.borrowed &&
      !editing &&
      Boolean(shelf?.films.length) &&
      shelf?.kind !== 'show',
    staleTime: 60_000,
    retry: false,
  })
  return listings.isEnabled ? (listings.data ?? {}) : {}
}

function SessionRoute() {
  const search = Route.useSearch()
  const { page: loaded, editing, people, wanted } = Route.useLoaderData()
  const { sessao } = Route.useParams()
  const page = withSince(useNoted(loaded, search.nota), search.desde)
  const matches = useCinemaMatches(page, editing)
  const surprise = useSurprise(
    sessao,
    search.surpresa,
    page !== null && page !== 'unknown' && page.session.open,
  )
  if (page && page !== 'unknown' && editing)
    return (
      <SessionAttendees
        session={page.session}
        people={people}
        refusal={search.erroPresentes}
      />
    )
  return (
    <CardWanted.Provider
      value={
        wanted.length > 0
          ? { lists: wanted, back: `/sessoes/${encodeURIComponent(sessao)}` }
          : null
      }
    >
      {page && page !== 'unknown' && (
        <PhoneSwipeOver session={sessao} page={page} />
      )}
      <CinemaMatches value={matches}>
        <SessionScreen
          page={page}
          notice={search.feito}
          refusal={search.erro}
          words={search.palavra}
          filters={search.filtro}
          excluded={search.tirar}
          suggest={search.sugestao === 'sim'}
          surprise={surprise}
        />
      </CinemaMatches>
    </CardWanted.Provider>
  )
}

/** A hand-off can leave the page before the turn finishes. */
async function sendTurn(session: string, post: PhonePost): Promise<boolean> {
  const sent = await phoneVotesMutation({
    data: {
      session,
      input: {
        ...post,
        love: post.love ?? [],
        hate: post.hate ?? [],
        want: post.want ?? [],
        willing: post.willing ?? [],
        moods: post.moods ?? [],
      },
    },
    fetch: (input, init) =>
      siteFetch(input as string, { ...init, keepalive: true }),
  }).catch(() => null)
  return sent !== null && 'status' in sent && sent.status === 204
}

const confirmMatch = (session: string, film: string) =>
  tonightMutation({ data: { session, input: { film } } })

/** The same-phone swipe over the Cartaz (#1482, #1530): right after Nova
 * Sessão opened it (`phoneAsked`), and whenever the Session's Votar asks
 * for it (`openVoting`), for a Dono among its Presentes, while tonight's
 * film is not confirmed. It opens on the turns this browser kept when it
 * was left ("Retomar votação"), else on the first turn. Leaving it reads
 * the Cartaz again, which the turns' Votos may have redone. */
function PhoneSwipeOver({
  session,
  page,
}: {
  session: string
  page: NonNullable<Exclude<SessionPageData, 'unknown'>>
}) {
  const [open, setOpen] = useState<{ resume: SavedTurns | null } | null>(null)
  const router = useRouter()
  const start = useEffectEvent(() =>
    setOpen({ resume: savedTurnsOf(savedVoting(session)) }),
  )
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      // Back from a name in a film's sheet (#1534) opens the turns again.
      if (!phoneAsked(session) && keptPhone(session) === null) return
      forgetPhoneAsk()
      start()
    })
    return () => cancelAnimationFrame(frame)
  }, [session])
  // In the commit that gives Votar its press: a later effect missed a press
  // that waited for the page to hydrate, and nothing opened (#3003).
  useLayoutEffect(() => onOpenVoting(session, start), [session])
  const close = () => {
    setOpen(null)
    void router.invalidate()
  }
  if (!open || !page.voteLink || page.billboard?.tonight?.confirmed) return null
  return (
    <PhoneSwipe
      session={session}
      resume={open.resume}
      shared={page.view?.shared}
      sharedPlan={page.view?.sharedPlan}
      members={page.view?.canShareVoting ? page.view.members : undefined}
      deal={(ask) =>
        readPhoneDeal({ data: { session, ...ask, away: [...ask.away] } })
      }
      send={(post) => sendTurn(session, post)}
      confirm={(film) => confirmMatch(session, film)}
      close={close}
    />
  )
}
