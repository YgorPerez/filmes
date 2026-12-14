import { mutate } from '#/content/mutations'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { createFileRoute, notFound, useRouter } from '@tanstack/react-router'
import { useEffect, useEffectEvent, useState } from 'react'
import {
  isNoteToken,
  isReplyRefusal,
  isSessionNotice,
} from '#/content/billboard-reply'
import { within } from '#/content/form-fields'
import {
  readRequestOptions,
  readSessionPage,
  surpriseParam,
} from '#/content/sessions'
import { readCartazWanted } from '#/content/household-list'
import { CardWanted } from '#/ui/household-list-wanted'
import { NotFound } from '#/ui/lost'
import { SessionAttendees } from '#/ui/session-attendees'
import { SessionScreen } from '#/ui/sessions'
import { sessionNoteQuery, surpriseQuery } from '#/ui/session-queries'
import type { Surprise } from '#/ui/session-surprise'
import { pendingShape } from '#/ui/page-pending'
import { phoneVotesPath, readPhoneDeal } from '#/content/phone-swipe'
import { sessionPath } from '#/content/session-paths'
import {
  forgetPhoneAsk,
  onOpenVoting,
  phoneAsked,
  savedVoting,
} from '#/ui/phone-ask'
import { PhoneSwipe, type PhonePost } from '#/ui/phone-swipe'
import { keptPhone, savedTurnsOf, type SavedTurns } from '#/ui/phone-saved'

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
      // The first load and the page without the JavaScript have them
      // from here; later the screen asks.
      nota ? queryClient.prefetchQuery(sessionNoteQuery(nota)) : null,
      surpresa
        ? queryClient.prefetchQuery(surpriseQuery(params.sessao, surpresa))
        : null,
    ])
    if (page === 'unknown') throw notFound()
    const editing = deps.editar && page?.session.attendees.some((a) => a.owner)
    const options = editing ? await readRequestOptions() : null
    // The Lista da Casa each card toggles (#502).
    const wanted = page?.billboard
      ? await readCartazWanted({ data: page.billboard.household ?? null })
      : []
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

function SessionRoute() {
  const search = Route.useSearch()
  const { page: loaded, editing, people, wanted } = Route.useLoaderData()
  const { sessao } = Route.useParams()
  const page = withSince(useNoted(loaded, search.nota), search.desde)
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
    </CardWanted.Provider>
  )
}

/** One turn's answers to `/sessoes/<id>/escolher`, as the link's deck
 * posts them; false when they were not kept. */
async function sendTurn(session: string, post: PhonePost): Promise<boolean> {
  const form = new FormData()
  form.set('presente', post.person)
  const fields = [
    ['deck', post.deck],
    ['sim', post.yes],
    ['nao', post.no],
    ['gostei', post.like],
    ['naogostei', post.dislike],
    ['nuncamais', post.never],
    ['reveria', post.rewatch],
  ] as const
  for (const [name, films] of fields)
    for (const film of films) form.append(name, film)
  // A não's Desfazer and the Nada agradou? (#1586).
  if (post.undo) form.set('desfazer', post.undo)
  for (const mood of post.moods ?? []) form.append('pedir-clima', mood)
  if (post.request) form.set('pedido', post.request)
  // The hand-off does not wait for it (#1584): a reload or a link away
  // must not drop it.
  const sent = await mutate(phoneVotesPath(session), form, {
    fetch: (input, init) => fetch(input, { ...init, keepalive: true }),
  }).catch(() => null)
  return sent !== null && 'status' in sent && sent.status === 204
}

/** The phone's match as tonight's film (#1511), as the Cartaz's Hoje é
 * este posts it; the redirect back to the Cartaz is not followed. */
const confirmMatch = (session: string, film: string) => {
  const form = new FormData()
  form.set('filme', film)
  return mutate(`${sessionPath(session)}/hoje`, form)
}

/** The same-phone swipe over the Cartaz (#1482, #1530): right after Nova
 * Sessão opened it (`phoneAsked`), and whenever the Session's Votar asks
 * for it (`openVoting`), for a Dono among its Presentes, while tonight's
 * film is not confirmed. It opens on the turns this browser kept when it
 * was left ("Voltar à votação"), else on the first turn. Leaving it reads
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
    const stop = onOpenVoting(session, start)
    return () => {
      cancelAnimationFrame(frame)
      stop()
    }
  }, [session])
  const close = () => {
    setOpen(null)
    void router.invalidate()
  }
  if (!open || !page.voteLink || page.billboard?.tonight?.confirmed) return null
  return (
    <PhoneSwipe
      session={session}
      resume={open.resume}
      deal={(ask) =>
        readPhoneDeal({ data: { session, ...ask, away: [...ask.away] } })
      }
      send={(post) => sendTurn(session, post)}
      confirm={(film) => confirmMatch(session, film)}
      close={close}
    />
  )
}
