import { AppLink } from '#/ui/app-link'
import { QueryClientContext, useQuery } from '@tanstack/react-query'
import { useRouter } from '@tanstack/react-router'
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type MouseEvent,
  type ReactNode,
} from 'react'
import { titlePath } from '#/content/paths'
import { buttonClass } from './ds/button-class'
import { EmptyState } from './ds/empty-state'
import { Sheet } from './ds/sheet'
import { FILM_PAGE } from './film-page.copy'
import { FilmView, FilmViewSkeleton, type FilmViewProps } from './film-view'
import { answerOf, filmViewQuery, type FilmViewData } from './film-view-query'
import { stampPoster } from './gallery-query'
import { PostAnswers } from './kit/mutation-form'
import { nameClicks, takeSheet } from './film-sheet-back'

// The Galeria's film sheet (#990): a tap on a poster opens the film's page
// over the grid, the same `FilmView` as `/filme/<id>`, in the design
// system's `tall` sheet (85% of a phone's screen; a panel on the right
// from 900px, the grid in view; #1342). While it reads, the page's skeleton. Its actions post
// as on the page, and an answer that comes back to the film's page stays
// in the sheet: the sheet reads the film again and says what was done.
// An answer that goes elsewhere (the Diário, a new Sessão) goes there.
// The film's own page, read ahead when "Abrir página" came into view
// (`client-links.ts`), is read again after each answer, so it opens with
// what the sheet just did (#1039).
// A name in it leads to `/nome/<QID>`, and Back opens the sheet again on
// the same film (#1534, `film-sheet-back.ts`).
// Without the JavaScript the poster is a link to the page.

type After = Pick<FilmViewProps, 'notice' | 'refusal' | 'done'>

export type FilmSheetState =
  | { status: 'loading' }
  | { status: 'failed' }
  | { status: 'ready'; data: FilmViewData }

/** The sheet over the Galeria, as `state` has the film. */
export function FilmViewSheet({
  id,
  kind = 'film',
  open,
  onClose,
  state,
  after = {},
}: {
  id: string
  kind?: 'film' | 'show'
  open: boolean
  onClose: () => void
  state: FilmSheetState
  /** What the last action did. */
  after?: After
}) {
  const page = state.status === 'ready' ? state.data.page : null
  const shown = page !== null && page !== 'unknown' ? page.kind : kind
  return (
    <Sheet
      open={open}
      onClose={onClose}
      size="tall"
      title={FILM_PAGE.sheetTitle[shown]}
      action={
        <AppLink
          href={titlePath(id, shown)}
          className={buttonClass({ variant: 'quiet', className: 'mr-1' })}
        >
          {FILM_PAGE.openPage}
        </AppLink>
      }
    >
      <div ref={nameClicks(() => ({ film: id }))}>
        <SheetContent state={state} after={after} />
      </div>
    </Sheet>
  )
}

/** What the sheet holds: the film, the skeleton while it comes, or why
 * there is none. */
function SheetContent({
  state,
  after,
}: {
  state: FilmSheetState
  after: After
}) {
  if (state.status === 'loading') return <FilmViewSkeleton />
  const page = state.status === 'ready' ? state.data.page : null
  if (page === null || page === 'unknown' || state.status !== 'ready')
    return <NoFilm unknown={page === 'unknown'} />
  return (
    <FilmView
      page={page}
      friends={state.data.friends}
      providers={state.data.providers}
      social={state.data.social}
      heading="h2"
      {...after}
    />
  )
}

/** The film the Catálogo does not know, or that could not be read. */
function NoFilm({ unknown }: { unknown: boolean }) {
  return (
    <EmptyState
      icon={unknown ? 'film' : 'alert'}
      title={unknown ? FILM_PAGE.unknown.title : FILM_PAGE.unavailableTitle}
    >
      {unknown ? FILM_PAGE.unknown.lead : FILM_PAGE.unavailable}
    </EmptyState>
  )
}

/** The routes of a title's own page, whose read-ahead an action in the
 * sheet makes old. */
const TITLE_ROUTES: ReadonlySet<string> = new Set(['/filme/$id/', '/serie/$id'])

/** What an action in a film's sheet does with its answer: one that comes
 * back to the film stays in the sheet (`after`), which reads the film
 * again, and so does the film's own page when it opens next; the poster
 * under the sheet says what she just did (#1695). */
export function useFilmAnswer(id: string) {
  // Neither in a story or a test that renders the sheet alone.
  const client = useContext(QueryClientContext)
  // None in a story or a test that renders the sheet alone.
  const router = useRouter({ warn: false }) as
    | ReturnType<typeof useRouter>
    | undefined
  const [after, setAfter] = useState<After>({})
  const onAnswer = (to: string) => {
    const answer = answerOf(to, id)
    if (answer === null) return false
    setAfter(answer)
    void client?.invalidateQueries({ queryKey: filmViewQuery(id).queryKey })
    if (client) void stampPoster(client, id)
    void router?.invalidate({
      filter: (match) =>
        TITLE_ROUTES.has(match.routeId) &&
        (match.params as { id?: string }).id === id,
    })
    return true
  }
  return { after, onAnswer }
}

/** The sheet of film `id`, read by its query; an action's answer that
 * comes back to the film stays here. */
function GalleryFilmSheet({
  id,
  kind,
  onClose,
}: {
  id: string
  kind?: 'film' | 'show'
  onClose: () => void
}) {
  const query = useQuery(filmViewQuery(id))
  const { after, onAnswer } = useFilmAnswer(id)
  const state: FilmSheetState = query.isPending
    ? { status: 'loading' }
    : query.isError
      ? { status: 'failed' }
      : { status: 'ready', data: query.data }
  return (
    <PostAnswers onAnswer={onAnswer}>
      <FilmViewSheet
        id={id}
        kind={kind}
        open
        onClose={onClose}
        state={state}
        after={after}
      />
    </PostAnswers>
  )
}

/** Opens a film's sheet over the screen; null where no sheet is set up. */
const OpenFilm = createContext<((id: string) => void) | null>(null)

/** The `onClick` of a link to a film's page (#990): where a sheet is set
 * up, a plain click opens it in place of the page; a click that asks for
 * a new tab or window (a modifier key, the middle button) is the link's. */
export function useFilmLinkClick(id: string) {
  const open = useContext(OpenFilm)
  if (open === null) return undefined
  return (event: MouseEvent<HTMLAnchorElement>) => {
    if (
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return
    event.preventDefault()
    open(id)
  }
}

/** The film sheet for the links under it (`useFilmLinkClick`), of the
 * `kind` the screen lists. */
export function FilmSheetHost({
  kind,
  children,
}: {
  kind?: 'film' | 'show'
  children: ReactNode
}) {
  const [film, setFilm] = useState<string | null>(null)
  // Back from a name in the sheet (#1534) opens it again on the film.
  // After the first render: the server's had no sheet.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const kept = takeSheet()
      if (kept) setFilm(kept.film)
    })
    return () => cancelAnimationFrame(frame)
  }, [])
  return (
    <OpenFilm.Provider value={setFilm}>
      {children}
      {film !== null && (
        <GalleryFilmSheet
          key={film}
          id={film}
          kind={kind}
          onClose={() => setFilm(null)}
        />
      )}
    </OpenFilm.Provider>
  )
}
