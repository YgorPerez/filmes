import { titleWord } from '@filmes/engine/title-word'
import type { FilmViewProps } from './film-view'
import { titleView, useTitleView } from './title-view'
import { FilmViewSkeleton } from './film-view-skeleton'
import { type FilmViewData, answerOf, filmViewQuery } from './my-taste-queries'
import { useRouter } from '@tanstack/react-router'
import {
  useSyncExternalStore,
  useEffect,
  type MouseEvent as PageClick,
  useContext,
  useDeferredValue,
  useState,
} from 'react'
import { Sheet } from './ds/sheet'
import { FILM_PAGE, type Kind } from './film-declared'
import type { ReactNode } from 'react'
import { AppLink } from './ds/button'
import { calendarKey } from '#/content/calendar'
import { seasonPath, titlePath } from '#/content/paths'
import { buttonClass } from './ds/button-class'
import { keepOnOpen, nameClicks } from './keep-sheet'
import type { KeptSheet } from './kept-sheet'
import { useVisitorSignIn } from './visitor-sign-in'
import { EmptyState } from './ds/notice'
import { QueryClientContext, useQuery } from '@tanstack/react-query'
import { stampPoster } from './gallery-stamp'
import { PostAnswers } from './post-form'
import { whenRests } from './when-rests'

// The Galeria's film sheet (#990): a tap on a poster opens the film's page over the grid, the same `FilmView` as
// `/filme/<id>`, in the design system's `tall` sheet (85% of a phone's screen; a panel on the right from 900px, the
// grid in view; #1342). While it reads, the page's skeleton. Its actions post as on the page, and an answer that
// comes back to the film's page stays in the sheet: the sheet reads the film again and says what was done. An answer
// that goes elsewhere (the Diário, a new Sessão) goes there. The film's own page, read ahead once the sheet rests
// (`usePageAhead`), is read again after each answer, so it opens with what the sheet just did (#1039). A
// name in it leads to `/nome/<QID>`, and Back opens the sheet again on the same film (#1534, `film-sheet-back.ts`).
// Until the page hydrates, a tap on the poster follows its link to the page.

export type After = Pick<FilmViewProps, 'notice' | 'refusal' | 'done'>

type FilmSheetState =
  | { status: 'loading'; name?: string }
  | { status: 'failed' }
  | { status: 'ready'; data: FilmViewData }

declare module '@tanstack/react-router' {
  interface HistoryState {
    playingPage?: string
  }
}

// Mask the existing route with the title's canonical URL. The sheet already
// renders FilmView. Keeping its tree alive preserves the media element and
// any in-flight resolver. A reload opens the canonical page.
function usePlayingPage(id: string, close: () => void) {
  const router = useRouter({ warn: false }) as
    | ReturnType<typeof useRouter>
    | undefined
  const expanded = useSyncExternalStore(
    (notify) => router?.subscribe('onResolved', notify) ?? (() => {}),
    () => router?.state.location.state.playingPage === id,
    () => false,
  )
  useEffect(() => {
    if (expanded)
      document
        .querySelector(
          'dialog[data-size="page"][open] [data-playing] > :first-child',
        )
        ?.scrollIntoView({ block: 'center' })
  }, [expanded])
  function open(event: PageClick<HTMLAnchorElement>) {
    if (
      !router ||
      event.button ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      !event.currentTarget.closest('dialog')?.querySelector('[data-playing]')
    )
      return false
    event.preventDefault()
    void router.navigate({
      to: '.',
      search: true,
      params: true,
      state: (prev) => ({ ...prev, playingPage: id }),
      mask: { to: event.currentTarget.pathname, unmaskOnReload: true },
      resetScroll: false,
    })
    return true
  }
  return {
    expanded,
    open,
    close: expanded ? () => router?.history.back() : close,
  }
}

/** The title's own page, read once its sheet is drawn and the browser rests: "Abrir página" opens it at once (#4914).
 * No `kind` until the sheet has the title. One that fails is read again by the link, which says why. */
function usePageAhead(
  id: string,
  kind: 'film' | 'show' | undefined,
  season: number | undefined,
) {
  const router = useRouter({ warn: false }) as
    | ReturnType<typeof useRouter>
    | undefined
  useEffect(() => {
    if (!router || !kind) return
    return whenRests(
      () =>
        void router.preloadRoute({
          to: titlePath(id, kind),
          search: season === undefined ? {} : { temporada: season },
        }),
    )
  }, [router, id, kind, season])
}

/** The sheet over the Galeria, as `state` has the film. */
function FilmViewSheet({
  id,
  kind = 'film',
  season,
  open,
  onClose,
  state,
  after = {},
}: {
  id: string
  kind?: 'film' | 'show'
  season?: number
  open: boolean
  onClose: () => void
  state: FilmSheetState
  /** What the last action did. */
  after?: After
}) {
  const page = state.status === 'ready' ? state.data.page : null
  const title = page !== null && page !== 'unknown' ? page : { kind }
  usePageAhead(id, page === null ? undefined : title.kind, season)
  return (
    <TitleSheet
      id={id}
      title={title}
      open={open}
      onClose={onClose}
      kept={() => ({ film: id })}
      season={season}
    >
      <SheetContent state={state} after={after} season={season} />
    </TitleSheet>
  )
}

/** The sheet around a title's page, over the Galeria or in a Session: its name, "Abrir página", and the video that
 * goes on playing when the page opens. */
export function TitleSheet({
  id,
  title,
  open = true,
  onClose,
  dark,
  vote = false,
  kept,
  season,
  className,
  children,
}: {
  id: string
  /** What the title is, for the sheet's name and its page. */
  title: { readonly kind: Kind; readonly anime?: boolean }
  open?: boolean
  onClose: () => void
  dark?: boolean
  /** The sheet is a vote's card: with Back from the page, it comes back (#1585). */
  vote?: boolean
  /** What Back from a name, or from the film's page, opens again (#1534). */
  kept: () => KeptSheet
  /** The season its page opens at (#4085). */
  season?: number
  className?: string
  children: ReactNode
}) {
  const playback = usePlayingPage(id, onClose)
  return (
    <Sheet
      open={open}
      onClose={playback.close}
      size={playback.expanded ? 'page' : 'tall'}
      dark={dark}
      title={titleWord(title)}
      action={
        !playback.expanded && (
          <AppLink
            href={seasonPath(id, title.kind, season)}
            onClick={(event) => {
              if (!playback.open(event) && vote) keepOnOpen(kept)(event)
            }}
            className={buttonClass({ variant: 'quiet', className: 'mr-1' })}
          >
            {FILM_PAGE.openPage}
          </AppLink>
        )
      }
    >
      <div className={className} ref={nameClicks(kept)}>
        {children}
      </div>
    </Sheet>
  )
}

/** What the sheet holds: the film, the skeleton while it comes, or why there is none. */
function SheetContent({
  state,
  after,
  season,
}: {
  state: FilmSheetState
  after: After
  season?: number
}) {
  // Over an open page a visitor reads (#2061): Entrar where her part would be.
  const visitor = useVisitorSignIn() !== null
  if (state.status === 'loading') return <FilmViewSkeleton name={state.name} />
  const page = state.status === 'ready' ? state.data.page : null
  if (page === null || page === 'unknown' || state.status !== 'ready')
    return <NoFilm unknown={page === 'unknown'} />
  return titleView.draw(
    true,
    {
      page,
      view: state.data.view,
      heading: 'h2',
      visitor,
      season,
      ...after,
    },
    null,
  )
}

/** The film the Catálogo does not know, or that could not be read. */
export function NoFilm({ unknown }: { unknown: boolean }) {
  return (
    <EmptyState
      icon={unknown ? 'film' : 'alert'}
      title={unknown ? FILM_PAGE.unknown.title : FILM_PAGE.unavailableTitle}
    >
      {unknown ? FILM_PAGE.unknown.lead : FILM_PAGE.unavailable}
    </EmptyState>
  )
}

/** The routes of a title's own page, whose read-ahead an action in the sheet makes old. */
const TITLE_ROUTES: ReadonlySet<string> = new Set(['/filme/$id/', '/serie/$id'])

/** What an action in a film's sheet does with its answer: one that comes back to the film stays in the sheet (`after`),
 * which reads the film again, and so does the film's own page when it opens next; the poster under the sheet says what she
 * just did (#1695). */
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
    const person = router?.state.matches[0]?.context.owner?.person
    if (person)
      void client?.invalidateQueries({
        queryKey: calendarKey(person),
        type: 'active',
      })
    if (client) void stampPoster(client, id)
    void router?.invalidate({
      filter: (match) =>
        match.routeId === '/explorar' ||
        (TITLE_ROUTES.has(match.routeId) &&
          (match.params as { id?: string }).id === id),
    })
    return true
  }
  return { after, onAnswer }
}

/** The sheet of film `id`, read by its query; an action's answer that comes back to the film stays here. */
export function GalleryFilmSheet({
  id,
  name,
  kind,
  season,
  onClose,
}: {
  id: string
  /** The title's, as its card says it, while the sheet reads. */
  name?: string
  kind?: 'film' | 'show'
  /** The season a show opens at (#4085); none, hers. */
  season?: number
  onClose: () => void
}) {
  const query = useQuery(filmViewQuery(id))
  const { after, onAnswer } = useFilmAnswer(id)
  const here = useTitleView()
  const waits = query.isPending || (query.data !== undefined && !here)
  // The page often comes while the sheet slides in: deferred, React draws it in
  // slices between the frames.
  const waited = useDeferredValue(waits)
  const state: FilmSheetState =
    waits || waited
      ? { status: 'loading', name }
      : query.isError
        ? { status: 'failed' }
        : { status: 'ready', data: query.data }
  return (
    <PostAnswers onAnswer={onAnswer}>
      <FilmViewSheet
        id={id}
        kind={kind}
        season={season}
        open
        onClose={onClose}
        state={state}
        after={after}
      />
    </PostAnswers>
  )
}
