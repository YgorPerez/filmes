import { keepPreviousData, useQuery } from '@tanstack/react-query'
import {
  createFileRoute,
  notFound,
  useRouterState,
} from '@tanstack/react-router'
import {
  isNoteToken,
  isReplyRefusal,
  isSessionNotice,
} from '#/content/billboard-reply'
import { countParam, within } from '#/content/form-fields'
import {
  readRequestOptions,
  readSessionPage,
  readSessionSeenCheck,
  surpriseParam,
} from '#/content/sessions'
import { readCartazWanted } from '#/content/household-list'
import { CardWanted } from '#/ui/household-list-wanted'
import { NotFound } from '#/ui/lost'
import { SessionAttendees } from '#/ui/session-attendees'
import { SessionScreen } from '#/ui/sessions'
import {
  seenCheckQuery,
  sessionNoteQuery,
  surpriseQuery,
} from '#/ui/session-queries'
import type { Surprise } from '#/ui/session-surprise'
import { pendingShape } from '#/ui/page-pending'

const isAttendeeEditRefusal = within(['vazio', 'falha'] as const)

export const Route = createFileRoute('/_owner/sessoes/$sessao/')({
  validateSearch: (search) => ({
    feito: isSessionNotice(search.feito) ? search.feito : undefined,
    // How many films Quem já viu? took off the list (#1291).
    saiu: countParam(search.saiu),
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
  // A post loads the page again itself, once (`useFetchForm`). A Sessão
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
    // Quem já viu? is a Recomendação of its own (#1059): the first load
    // and the page without the JavaScript wait for it, on the server, and
    // it goes in the loader's data, there at hydration; in the browser
    // the screen asks once the page is in (`useSeenCheck`).
    const seenCheck =
      typeof window === 'undefined' && page?.session.open
        ? await readSessionSeenCheck({ data: params.sessao })
        : undefined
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
      seenCheck,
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

/** The page with its Quem já viu?, once read (`seenCheckQuery`). Asked
 * only once the router is idle: the server computes it on the one thread
 * that answers the page's other reads, which must not wait behind it. */
function useSeenCheck(
  page: SessionPageData,
  session: string,
  loaded: SeenCheck | undefined,
) {
  const open = page !== null && page !== 'unknown' && page.session.open
  const idle = useRouterState({ select: (state) => state.status === 'idle' })
  const asked = useQuery({
    ...seenCheckQuery(session, open ? page.session.version : 0),
    enabled: open && idle && loaded === undefined,
  }).data
  const people = loaded ?? asked
  if (!open || people === undefined) return page
  return { ...page, seenCheck: people }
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
function withSince(page: ReturnType<typeof useSeenCheck>, since?: number) {
  if (since === undefined || !page || page === 'unknown') return page
  return { ...page, since }
}
type SeenCheck = Awaited<ReturnType<typeof readSessionSeenCheck>>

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
  const {
    feito,
    saiu,
    erro,
    palavra,
    filtro,
    tirar,
    erroPresentes,
    sugestao,
    nota,
    surpresa,
    desde,
  } = Route.useSearch()
  const {
    page: loaded,
    editing,
    people,
    wanted,
    seenCheck,
  } = Route.useLoaderData()
  const { sessao } = Route.useParams()
  const page = withSince(
    useSeenCheck(useNoted(loaded, nota), sessao, seenCheck),
    desde,
  )
  const surprise = useSurprise(
    sessao,
    surpresa,
    page !== null && page !== 'unknown' && page.session.open,
  )
  if (page && page !== 'unknown' && editing)
    return (
      <SessionAttendees
        session={page.session}
        people={people}
        refusal={erroPresentes}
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
      <SessionScreen
        page={page}
        notice={feito}
        seenLeft={saiu}
        refusal={erro}
        words={palavra}
        filters={filtro}
        excluded={tirar}
        suggest={sugestao === 'sim'}
        surprise={surprise}
      />
    </CardWanted.Provider>
  )
}
