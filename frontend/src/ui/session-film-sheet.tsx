import type { BillboardPerson } from '@filmes/engine'
import { useContext, useState, type ReactNode, useEffect, useId } from 'react'
import { AppLink } from './ds/button'
import { formButtonClass, buttonClass } from './ds/button-class'
import { InlineIcon } from './ds/icons'
import {
  QueryClient,
  QueryClientContext,
  useQuery,
} from '@tanstack/react-query'
import type { FilmSheet as SheetData } from '#/platform/session-votes'
import { titlePath } from '#/content/paths'
import {
  BillboardEvidence,
  EloGroups,
  Predicted,
  FilmView,
  FilmViewSkeleton,
  type FilmViewProps,
  useFilmAnswer,
  NoFilm,
} from './film-view'
import { filmViewQuery, type FilmViewData } from './film-view-query'
import { ContentNotesSection } from './film-details'
import { cx } from './ds/cx'
import { EvidenceKey } from './ds/evidence-line'
import { Sheet } from './ds/sheet'
import { scrollSheetTo } from './ds/sheet-scroll'
import { keepOnOpen, nameClicks, type KeptSheet } from './film-sheet-back'
import { FILM_PAGE, PEOPLE_SECTION_ID, SECTION_SCROLL } from './film-declared'
import { PostAnswers } from './post-form'
import { SESSION_SHEET } from './billboard-request'
import { useContentNotesLoader } from './content-notes-loader'

const TRAILER = {
  /** The button that loads the player. */
  play: 'Ver o trailer',
  /** Its name, for a screen reader: the film's. */
  playLabel: (title: string) => `Ver o trailer de ${title}`,
  /** The player's frame, for a screen reader. */
  frame: (title: string) => `Trailer de ${title}`,
  close: 'Fechar o trailer',
  closeLabel: (title: string) => `Fechar o trailer de ${title}`,
  /** The small link out, beside the button and the player. */
  youtube: 'Abrir no YouTube',
} as const

// The film's trailer played in place (#636): a button, "Ver o trailer",
// that only when tapped swaps in YouTube's player from the nocookie host,
// playing at once (the tap is the gesture). Nothing of YouTube loads
// before it: no thumbnail, no script. Fechar or Esc takes the player out
// and gives the focus back to the button; Esc there never closes the sheet
// around it. "Abrir no YouTube" stays as a small link. Where no frame may
// load (`inPlace` false: the MCP Apps view) or the address is not a
// YouTube video, it is that link only.

const EMBED = 'https://www.youtube-nocookie.com/embed/'

const ID = /^[\w-]+$/u

/** The video of a YouTube watch link (the engine's, #289); `null` for any
 * other address. */
function youtubeId(trailer: string): string | null {
  let url: URL
  try {
    url = new URL(trailer)
  } catch {
    return null
  }
  const id = url.searchParams.get('v')
  return /(^|\.)youtube\.com$/u.test(url.hostname) && id && ID.test(id)
    ? id
    : null
}

function YoutubeLink({ trailer }: { trailer: string }) {
  return (
    <AppLink
      href={trailer}
      target="_blank"
      rel="noopener noreferrer"
      className={formButtonClass({ variant: 'link' })}
    >
      {TRAILER.youtube}
    </AppLink>
  )
}

type TrailerPlayerProps = {
  /** The YouTube watch link. */
  trailer: string
  /** The film's title, which the button and the player name. */
  title: string
  inPlace?: boolean
}

export function TrailerPlayer({
  trailer,
  title,
  inPlace = true,
}: TrailerPlayerProps) {
  const [playing, setPlaying] = useState(false)
  // Closing gives the focus back to the button, never on the first render.
  const [closed, setClosed] = useState(false)
  const id = inPlace ? youtubeId(trailer) : null
  if (id === null) return <YoutubeLink trailer={trailer} />
  const close = () => {
    setPlaying(false)
    setClosed(true)
  }
  if (!playing)
    return (
      <div className="flex flex-wrap items-center gap-x-lg">
        <button
          type="button"
          aria-label={TRAILER.playLabel(title)}
          ref={(button) => {
            if (closed) button?.focus()
          }}
          onClick={() => setPlaying(true)}
          className={formButtonClass({ variant: 'option' })}
        >
          <InlineIcon name="play" className="size-[18px]" />
          {TRAILER.play}
        </button>
        <YoutubeLink trailer={trailer} />
      </div>
    )
  return (
    <div
      className="flex flex-col gap-xs"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        event.preventDefault()
        event.stopPropagation()
        close()
      }}
    >
      <iframe
        src={`${EMBED}${id}?autoplay=1`}
        title={TRAILER.frame(title)}
        allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
        allowFullScreen
        // YouTube refuses to play an embed that sends no referrer.
        referrerPolicy="strict-origin-when-cross-origin"
        className="aspect-video w-full rounded-panel border-0 bg-case"
      />
      <div className="flex flex-wrap items-center gap-x-lg">
        <button
          type="button"
          aria-label={TRAILER.closeLabel(title)}
          ref={(button) => button?.focus()}
          onClick={close}
          className={formButtonClass({ variant: 'option' })}
        >
          <InlineIcon name="close" className="size-[18px]" />
          {TRAILER.close}
        </button>
        <YoutubeLink trailer={trailer} />
      </div>
    </div>
  )
}

// The film's sheet opened from a Session (#1534): the whole film page, the
// same `FilmView` as `/filme/<id>` and the Galeria's sheet, never weaker
// than it. Over it, right under the head, the night's actions (`actions`:
// the swipe's Votos and reveria, the ranking's moves, the Cartaz's marks);
// after "Por que", "Fatos de cada um", one tab per Presente with every line
// of that person's Evidência about the film and her Nota prevista. A screen
// opens it on that section with `section: 'people'` (the Cartaz's "Fatos
// de cada um").
//
// The people are whom the Session's sheet names (`presentes`): the server
// sends a Presente her own, the Dono everyone's, so the Link shows only
// what it already did (#516). Where the screen is not the logged-in
// account's own (`own: false`: the Link, the swipe that goes around the
// sofa), the page's part of whoever is logged in stays out: her Nota and
// actions, Amigos que viram, the Listas.
//
// A name (an actor, the director) is a link to `/nome/<QID>`; tapping it
// keeps the sheet for Back (`film-sheet-back.ts`), with what the screen
// under it gives (`keep`).

/** The night's people and their part of the film. */
type SheetPresentes = {
  people: readonly BillboardPerson[]
  sheet: SheetData | null
  /** A guest's own line when nothing is known of her (#1100). */
  unknownTaste?: string
}

type SessionFilmSheetProps = {
  id: string
  kind?: 'film' | 'show'
  onClose: () => void
  presentes: SheetPresentes
  /** The night's actions, at the top. */
  actions?: ReactNode
  /** Opens on "Fatos de cada um". */
  section?: 'people'
  /** The logged-in account's own screen: her part of the page shows. */
  own?: boolean
  /** Dark in both themes, over the swipe's deck (#420). */
  dark?: boolean
  /** What the screen under the sheet keeps for Back from a name. */
  keep?: () => unknown
  /** The sheet is a vote's card (#1585): "Abrir página" leads to a page
   * that says "Voltar à votação". */
  vote?: boolean
}

type SessionSheetState =
  | { status: 'loading' }
  | { status: 'failed' }
  | { status: 'ready'; data: FilmViewData }

/** Where nothing provides a client (a story, a test), the sheet's own. */
let fallback: QueryClient | null = null

const fallbackClient = () =>
  (fallback ??= new QueryClient({
    defaultOptions: { queries: { retry: false } },
  }))

/** The sheet, reading the film's page. */
export function SessionFilmSheet(props: SessionFilmSheetProps) {
  const client = useContext(QueryClientContext) ?? fallbackClient()
  const query = useQuery(filmViewQuery(props.id), client)
  const state: SessionSheetState = query.isPending
    ? { status: 'loading' }
    : query.isError
      ? { status: 'failed' }
      : { status: 'ready', data: query.data }
  if (props.own === false)
    return <SessionFilmSheetView {...props} state={state} />
  return <OwnSheet {...props} state={state} />
}

/** Her own screen: an action of hers that comes back to the film stays in
 * the sheet and says what it did, as in the Galeria's. */
function OwnSheet(props: SessionFilmSheetProps & { state: SessionSheetState }) {
  const { after, onAnswer } = useFilmAnswer(props.id)
  return (
    <PostAnswers onAnswer={onAnswer}>
      <SessionFilmSheetView {...props} after={after} />
    </PostAnswers>
  )
}

/** The sheet as `state` has the film. */
function SessionFilmSheetView({
  id,
  kind = 'film',
  onClose,
  presentes,
  actions,
  section,
  own = true,
  dark = false,
  keep,
  vote = false,
  state,
  after = {},
}: SessionFilmSheetProps & {
  state: SessionSheetState
  /** What her last action in the sheet did. */
  after?: Pick<FilmViewProps, 'notice' | 'refusal' | 'done'>
}) {
  const page = state.status === 'ready' ? state.data.page : null
  const shown = page !== null && page !== 'unknown' ? page.kind : kind
  const ready = page !== null && page !== 'unknown'
  useOpenOn(section, ready)
  const top = <SheetTop actions={actions} film={ready ? page : null} />
  const people = <PresentesSection film={id} presentes={presentes} />
  // What Back from a name, or from the film's page, opens again (#1534,
  // #1585).
  const kept = (): KeptSheet => ({
    film: id,
    ...(section && { section }),
    ...(keep && { state: keep() }),
    ...(vote && { vote: true }),
  })
  return (
    <Sheet
      open
      onClose={onClose}
      size="tall"
      dark={dark}
      bridge
      title={FILM_PAGE.sheetTitle[shown]}
      action={
        <AppLink
          href={titlePath(id, shown)}
          // From a vote, the card comes back with Back (#1585).
          onClick={vote ? keepOnOpen(kept) : undefined}
          className={buttonClass({ variant: 'quiet', className: 'mr-1' })}
        >
          {FILM_PAGE.openPage}
        </AppLink>
      }
    >
      <div className="flex flex-col gap-8 pb-lg" ref={nameClicks(kept)}>
        <SheetFilm
          state={state}
          own={own}
          session={{ top, people }}
          after={after}
        />
        <NotesOf film={id} />
      </div>
    </Sheet>
  )
}

/** The film as `state` has it, with the night's `session` parts; while
 * it comes, or when there is none, the skeleton or why, and the parts. */
function SheetFilm({
  state,
  own,
  session,
  after,
}: {
  state: SessionSheetState
  own: boolean
  session: { top: ReactNode; people: ReactNode }
  after: Pick<FilmViewProps, 'notice' | 'refusal' | 'done'>
}) {
  const page = state.status === 'ready' ? state.data.page : null
  if (state.status !== 'ready' || page === null || page === 'unknown')
    return (
      <>
        {state.status === 'loading' ? (
          <FilmViewSkeleton />
        ) : (
          <NoFilm unknown={page === 'unknown'} />
        )}
        {session.top}
        {session.people}
      </>
    )
  return (
    <FilmView
      page={own ? page : { ...page, viewer: null }}
      friends={own ? state.data.friends : null}
      providers={state.data.providers}
      social={own ? (state.data.social ?? null) : null}
      heading="h2"
      session={session}
      {...after}
    />
  )
}

/** Above the film: the marks the Cartaz gives, then the trailer, played
 * in place as the swipe's sheet had it (#636); the page keeps its link
 * out, among the film elsewhere. */
function SheetTop({
  actions,
  film,
}: {
  actions?: ReactNode
  film: { trailer: string | null; title: string } | null
}) {
  const trailer = film?.trailer ?? null
  if (!actions && !trailer) return null
  return (
    <div className="flex flex-col gap-md">
      {actions}
      {film && trailer && (
        <TrailerPlayer trailer={trailer} title={film.title} />
      )}
    </div>
  )
}

/** No film to show: one the Catálogo does not know, or a failed read. */

/** The Notas de conteúdo (#639), where the screen gives a loader. */
function NotesOf({ film }: { film: string }) {
  const load = useContentNotesLoader()
  return load ? <ContentNotesSection film={film} load={load} /> : null
}

/** Opened on a section: scrolls to it once the page is in. */
function useOpenOn(section: 'people' | undefined, ready: boolean) {
  useEffect(() => {
    if (section !== 'people' || !ready) return
    // The sheet's body alone: a `scrollIntoView` took the header and its
    // X off the top (#1590).
    const frame = requestAnimationFrame(() =>
      scrollSheetTo(document.getElementById(PEOPLE_SECTION_ID)),
    )
    return () => cancelAnimationFrame(frame)
  }, [section, ready])
}

/** The tab a sheet opens on: whoever looks, else the first. */
const firstOf = (people: readonly BillboardPerson[]) =>
  (people.find((p) => p.owner) ?? people[0])?.slug ?? null

/** "Fatos de cada um": one tab per Presente, each with her Nota prevista
 * and every line of her Evidência, or that there is no Fato. The arrows
 * move between the tabs, as a tab list does. */
function PresentesSection({
  film,
  presentes,
}: {
  film: string
  presentes: SheetPresentes
}) {
  const { people, sheet } = presentes
  const heading = useId()
  const base = useId()
  const [on, setOn] = useState(() => firstOf(people))
  if (people.length === 0) return null
  const chosen = people.find((p) => p.slug === on) ?? people[0]!
  const move = (by: number) => {
    const at = people.findIndex((p) => p.slug === chosen.slug)
    const next = people[(at + by + people.length) % people.length]!
    setOn(next.slug)
    document.getElementById(`${base}-${next.slug}`)?.focus()
  }
  return (
    <section
      id={PEOPLE_SECTION_ID}
      aria-labelledby={heading}
      className={`flex flex-col gap-3 ${SECTION_SCROLL}`}
    >
      <h2 id={heading} className="text-title-m">
        {SESSION_SHEET.people}
      </h2>
      {sheet?.cautiousBetReason && (
        <p className="text-evidence text-ink-2">{sheet.cautiousBetReason}</p>
      )}
      {people.length > 1 && (
        <div
          role="tablist"
          aria-label={SESSION_SHEET.tabs}
          className="flex flex-wrap gap-1 rounded-md bg-sunken p-1"
          onKeyDown={(event) => {
            if (event.key === 'ArrowRight') move(1)
            else if (event.key === 'ArrowLeft') move(-1)
            else return
            event.preventDefault()
          }}
        >
          {people.map((person) => {
            const selected = person.slug === chosen.slug
            return (
              <button
                key={person.slug}
                id={`${base}-${person.slug}`}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls={`${base}-panel`}
                tabIndex={selected ? 0 : -1}
                onClick={() => setOn(person.slug)}
                className={cx(
                  'flex min-h-touch flex-1 items-center justify-center rounded-sm px-3 text-control-s transition-colors duration-(--duration-state) focus-visible:outline-2 focus-visible:outline-brand-ink',
                  selected
                    ? 'bg-lifted font-bold text-fg'
                    : 'text-fg-2 hover:text-fg',
                )}
              >
                {person.label}
              </button>
            )
          })}
        </div>
      )}
      <div
        id={`${base}-panel`}
        {...(people.length > 1 && {
          role: 'tabpanel',
          'aria-labelledby': `${base}-${chosen.slug}`,
        })}
        className="flex flex-col gap-3"
      >
        <PersonFacts
          film={film}
          person={chosen}
          sheet={sheet}
          unknownTaste={presentes.unknownTaste}
        />
      </div>
    </section>
  )
}

/** One Presente's part: her Nota prevista, then each line of hers, the
 * strongest first, as the Session gave them, grouped by elo (#1591). */
function PersonFacts({
  film,
  person,
  sheet,
  unknownTaste,
}: {
  film: string
  person: BillboardPerson
  sheet: SheetData | null
  unknownTaste: string | undefined
}) {
  const lines = (sheet?.lines ?? []).filter((line) =>
    line.people.includes(person.slug),
  )
  const ratings = (sheet?.predictedRatings ?? []).filter(
    (p) => p.person === person.slug,
  )
  const without = sheet?.withoutFact.includes(person.slug) ?? false
  // Her own name before each line says nothing in her own tab.
  const unnamed = new Map<string, BillboardPerson>()
  if (lines.length === 0 && ratings.length === 0 && !without)
    return <p className="text-body-m text-fg-2">{SESSION_SHEET.nothing}</p>
  return (
    <>
      <Predicted ratings={ratings} people={[person]} film={film} />
      {lines.length > 0 && <EvidenceKey />}
      <EloGroups
        lines={lines}
        label={SESSION_SHEET.why}
        render={(line) => (
          <BillboardEvidence
            key={`${line.people.join(' ')}:${line.text}`}
            line={line}
            people={unnamed}
          />
        )}
        after={
          without && (
            <li className="text-evidence text-ink-2">
              {person.owner && unknownTaste
                ? unknownTaste
                : SESSION_SHEET.noFact(person.label)}
            </li>
          )
        }
      />
    </>
  )
}
