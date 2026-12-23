import { AppLink } from './ds/button'

import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
  useCallback,
  Suspense,
  lazy,
  use,
  useDeferredValue,
} from 'react'
import { SHELVES_NOW_PATH, sessionPath } from '#/content/paths'
import type {
  LatestSession,
  HomeData,
  HomeShelves,
  ShelfFilm,
  ShelfPageView,
  ShelfView,
} from '#/platform/sessions'
import { buttonClass, PAGE_ACTION } from './ds/button-class'
import { cx } from './ds/cx'
import { HOME, SHELVES, hasNotas, isFirstVisit } from './session-actions'

import { Icon as DsIcon } from './ds/icons'

import { filmPath, titlePath } from '#/content/paths'
import { ROW_MAX, shelfPath } from '#/content/paths'
import { CARD_ACTION, CardMenu } from './ds/card-menu'
import {
  sameFacts,
  useCardMarks,
  type CardMarks,
  type CardSends,
} from './card-marks'
import {
  FinderCard,
  FinderCardSkeleton,
  ShelfRowSkeleton,
} from './ds/finder-card'
import type { ShowDone } from '#/content/person-action'
import type { ShowsView } from '#/platform/film-page'
import { LinkList } from './ds/fold-row'
import type { HomeFilm } from './ds/finder-home'
import { FinderHero, FinderHeroSkeleton } from './ds/finder-hero'
import {
  cardLabel,
  homeFeature,
  homeRows,
  orderedShelves,
} from '@filmes/finder/home'

import { removeFromContinue } from '#/content/continue-watching'
import { REMOVE_CONTINUE } from './social-labels'
import { useInstallPath } from './page-pending'
import { VisitorActions } from './open-page'
import { useVisitorSignIn } from './visitor-sign-in'
import { ShelfRow, ShelfItem } from './ds/shelf-row'

const ContinueRow = import.meta.env.SSR
  ? (await import('./ds/continue-row')).ContinueRow
  : lazy(async () => ({
      default: (await import('./ds/continue-row')).ContinueRow,
    }))

const InstallInvite = lazy(async () => ({
  default: (await import('./install-sheet')).InstallInvite,
}))

const StaleSessions = import.meta.env.SSR
  ? (await import('./stale-sessions')).StaleSessions
  : lazy(async () => ({
      default: (await import('./stale-sessions')).StaleSessions,
    }))

const ShowProgress = import.meta.env.SSR
  ? (await import('./stale-sessions')).ShowProgress
  : lazy(async () => ({
      default: (await import('./stale-sessions')).ShowProgress,
    }))

const Latest = import.meta.env.SSR
  ? (await import('./home-latest')).Latest
  : lazy(async () => ({ default: (await import('./home-latest')).Latest }))

const Guide = import.meta.env.SSR
  ? (await import('./home-guide')).Guide
  : lazy(async () => ({ default: (await import('./home-guide')).Guide }))

// The home's parts in the Sala de cinema (DESIGN.md, #991): the recommendation with Assistir, the screen's one velvet
// button (#2830); the question and "Pedir filme"; the latest Sessão as a short list of its films, or once counted, a card with what they saw and how it went
// (#1459); and the setup guide while a step is pending. The guide is never in the way of asking for a film.

// --- the request ---------------------------------------------------------------

/** The page's title, what a request gives back, and "Pedir filme", full
 * width under the thumb, the one way in: the Dica's link went with the step-by-step flow (#1480). The velvet is
 * Assistir's in the recommendation above (#2830), the way back's with tonight's Sessão (#1417) and the guide's Dar
 * notas on the first visit (#1109, #2731): there this one is an outline, and velvet only with none of them. */
function Ask({ secondary }: { secondary: boolean }) {
  const { ask } = HOME
  return (
    <section aria-labelledby="pedir" className="flex flex-col gap-4">
      <h1
        id="pedir"
        className="text-display text-balance font-stretch-condensed min-[900px]:text-display-wide"
      >
        {ask.title}
      </h1>
      <p className="text-body-m text-pretty text-fg-2">{ask.lead}</p>
      <AppLink
        href={NEW_SESSION}
        className={buttonClass({
          variant: secondary ? 'secondary' : 'primary',
          size: 'lg',
          className: PAGE_ACTION,
        })}
      >
        <DsIcon name="plus" size={20} />
        {HOME.request}
      </AppLink>
    </section>
  )
}

const NEW_SESSION = '/sessoes/nova'

/** Before the first Sessão: where it will show. */
function NoSession() {
  return (
    <p className="rounded-md border border-line-strong px-4 py-6 text-center text-body-m text-fg-2">
      {HOME.latest.none}
    </p>
  )
}

/** Who was there, the Dono first and as "Você". */
const attendeesOf = (s: LatestSession, person: string) => {
  const others = s.attendees.filter((a) => a.person !== person)
  const names = others.map((a) => a.name)
  return others.length < s.attendees.length
    ? [HOME.latest.you, ...names]
    : names
}

// --- tonight's Sessão -----------------------------------------------------------

/** How many of tonight's titles the card names. */
const TONIGHT_TITLES = 3

/** Tonight's open Sessão she is in (#1417), first on the page: the day,
 * who is in it, its first titles and the way back, the screen's one
 * velvet button. A Dono who opened it an hour ago comes back to it, not
 * to a second request. */
function TonightSession({
  session: s,
  person,
  today,
}: {
  session: LatestSession
  person: string
  today: string
}) {
  const { latest } = HOME
  const titles = s.recommendation.slice(0, TONIGHT_TITLES)
  return (
    <section
      aria-labelledby="sessao-de-hoje"
      className="flex flex-col gap-3 rounded-md border border-line bg-raised p-4"
    >
      <div className="flex flex-col">
        <h2 id="sessao-de-hoje" className="text-title-m">
          {latest.tonight}
        </h2>
        <span className="text-caption text-fg-2">
          {latest.when(s.date, today, attendeesOf(s, person))}
        </span>
      </div>
      {titles.length > 0 && (
        <ol
          aria-label={latest.films}
          className="flex flex-col gap-1 text-body-m"
        >
          {titles.map((film, i) => (
            <li key={film.id} className="flex min-w-0 gap-2">
              <span className="w-4 shrink-0 text-fg-2 tabular-nums">
                {i + 1}
              </span>
              <span className="min-w-0 truncate">{film.title}</span>
            </li>
          ))}
        </ol>
      )}
      <AppLink
        href={sessionPath(s.id)}
        className={buttonClass({ size: 'lg', className: PAGE_ACTION })}
      >
        {latest.back}
      </AppLink>
    </section>
  )
}

// The Prateleiras (#654): one titled row of poster cards per shelf of the engine (#653), each card a link to the
// film's page (#472). A row scrolls sideways (a swipe, the wheel, or Tab through its links); it holds the 12 films
// the engine gives, never more. Redrawn on the design system's shelf row in #992. Each card says her Nota prevista,
// when there is one. Only the visitor catalog staggers repeated titles (#1228). Signed-in rows follow the Finder,
// preserving each shelf's order. Every viewer gets the same loading, empty and retry states.
//
// Each shelf keeps up to 100 films (#1479): a row whose shelf has more than its first page has "Ver todos" beside its
// arrows, to the shelf's own page. Near its end the row brings 12 more by itself (`load`), up to `ROW_MAX`, and then
// ends in a "Ver todos" card; the same on a phone and a desktop. Without the script, or a page that did not come, the
// row ends in the card where it stops. The films a later page brings that the row already shows are left out.

/** Each row with the films a row above it already showed moved to its
 * end, in their order: no two rows open on the same films, and every row
 * keeps all of the engine's films. */
function staggerOpenings(
  rows: ReadonlyArray<ShelfView>,
): ReadonlyArray<ShelfView> {
  const shown = new Set<string>()
  return rows.map((row) => {
    const fresh = row.films.filter((f) => !shown.has(f.id))
    const repeated = row.films.filter((f) => shown.has(f.id))
    for (const f of fresh) shown.add(f.id)
    return { ...row, films: [...fresh, ...repeated] }
  })
}

/** Reads a page of the shelf `slug` from `cursor`: 'unknown' or null
 * when it did not come. */
type ShelfLoader = (
  slug: string,
  cursor: number,
) => Promise<ShelfPageView | 'unknown' | null>

/** Her shelves, one row each, with a retry when none came. A
 * visitor's Hoje (#2063) draws its Catálogo rows with them too. */
export function Shelves({
  shelves,
  load,
}: {
  shelves: HomeShelves
  /** Brings more films to a row near its end; without it, each row
   * holds its first page. */
  load?: ShelfLoader
}) {
  const populated = shelves.shelves.filter((row) => row.films.length > 0)
  if (!populated.length)
    return (
      <div className="flex flex-col items-start gap-3">
        <p className="text-body-m text-fg-2">
          {shelves.failed ? SHELVES.none : 'Sem títulos por aqui.'}
        </p>
        <AppLink
          data-reload
          href={SHELVES_NOW_PATH}
          className={buttonClass({ variant: 'secondary' })}
        >
          Tentar novamente
        </AppLink>
      </div>
    )
  const visitor = populated.some(
    (row) => row.key === 'cinema' || row.key === 'genre',
  )
  const rows = visitor ? staggerOpenings(populated) : orderedShelves(populated)
  return (
    <div className="flex flex-col gap-section font-ui text-fg">
      {rows.map((shelf, n) => (
        <GrowingRow
          key={`${shelf.key}-${shelf.title}`}
          shelf={shelf}
          load={load}
          first={n === 0}
        />
      ))}
    </div>
  )
}

/** Calls `onSight` when the element the ref is on comes on screen: inside
 * the row, whose overflow clips it, so only once scrolled to. */
function useOnSight(onSight: () => void) {
  const [node, setNode] = useState<Element | null>(null)
  useEffect(() => {
    if (!node || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) onSight()
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [node, onSight])
  return setNode
}

/** Where a row stands: its films, how many the engine served, and whether
 * it brings no more by itself. */
type RowState = {
  readonly films: ReadonlyArray<ShelfFilm>
  readonly served: number
  readonly busy: boolean
  readonly done: boolean
}

/** The row's films, and the page that comes when its end is near. */
function useGrowingFilms(shelf: ShelfView, load: ShelfLoader | undefined) {
  const served = shelf.films.length
  const [row, setRow] = useState<RowState>({
    films: shelf.films,
    served,
    busy: false,
    done: load === undefined || served >= Math.min(shelf.total, ROW_MAX),
  })
  const more = useCallback(() => {
    if (row.busy || row.done || load === undefined) return
    setRow((current) => ({ ...current, busy: true }))
    void load(shelf.slug, row.served).then(
      (page) => setRow((current) => grown(current, page)),
      () => setRow((current) => ({ ...current, busy: false, done: true })),
    )
  }, [row, load, shelf.slug])
  return { row, more }
}

/** The row after a page: its new films at the end; done on the last page,
 * at `ROW_MAX`, or when the page did not come. */
function grown(
  row: RowState,
  page: ShelfPageView | 'unknown' | null,
): RowState {
  if (page === null || page === 'unknown')
    return { ...row, busy: false, done: true }
  const shown = new Set(row.films.map((f) => f.id))
  const films = page.films.slice(0, Math.max(ROW_MAX - row.served, 0))
  const served = row.served + films.length
  return {
    films: [...row.films, ...films.filter((f) => !shown.has(f.id))],
    served,
    busy: false,
    done: page.next === null || served >= ROW_MAX,
  }
}

/** One shelf's row: its films, more near its end, and "Ver todos". */
function GrowingRow({
  shelf,
  load,
  first,
}: {
  shelf: ShelfView
  load: ShelfLoader | undefined
  /** The page's first row: its first posters load first. */
  first: boolean
}) {
  const { row, more } = useGrowingFilms(shelf, load)
  const nearEnd = useOnSight(more)
  const hasMore = shelf.total > shelf.films.length
  const trigger = Math.max(row.films.length - 3, 0)
  return (
    <ShelfRow
      deferDrag
      title={shelf.title}
      aside={
        hasMore && (
          <AppLink
            href={shelf.href ?? shelfPath(shelf.slug)}
            aria-label={SHELVES.seeAllLabel(shelf.title)}
            className="inline-flex min-h-11 items-center px-2 text-control-s text-fg-2 underline underline-offset-4 hover:text-fg"
          >
            {SHELVES.seeAll}
          </AppLink>
        )
      }
    >
      {row.films.map((film, i) => (
        <ShelfItem key={film.id}>
          {i === trigger && !row.done && (
            <span
              ref={nearEnd}
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
            />
          )}
          <FilmCard film={film} priority={first && i < 3} heading="h3" />
        </ShelfItem>
      ))}
      {row.busy && (
        <ShelfItem>
          <FinderCardSkeleton />
          <span role="status" className="sr-only">
            {SHELVES.loadingMore}
          </span>
        </ShelfItem>
      )}
      {row.done && shelf.total > row.served && (
        <ShelfItem>
          <SeeAllCard shelf={shelf} />
        </ShelfItem>
      )}
    </ShelfRow>
  )
}

/** A film's page, playing at once. */
const playPath = (id: string) => filmPath(id) + '#continuar'

const PlaybackFractions = createContext<Record<string, number>>({})

/** What she says of the page's titles from their cards and the hero
 * (#2968); none for a visitor. */
const Marks = createContext<CardMarks | undefined>(undefined)

/** Marks the cards under it, all of them together: a film stands in more
 * than one row. */
export function MarkedCards({
  sends,
  children,
}: {
  sends?: CardSends
  children: ReactNode
}) {
  return <Marks value={useCardMarks(sends, sameFacts)}>{children}</Marks>
}

export function FilmCard({
  heading = 'h2',
  film,
  priority,
}: {
  film: HomeFilm
  heading?: 'h2' | 'h3'
  priority: boolean
}) {
  const marks = useContext(Marks)
  const visitor = useVisitorSignIn()
  const card = {
    ...(marks?.film(film) ?? film),
    progress: useContext(PlaybackFractions)[film.id] ?? film.progress,
  }
  return (
    <CardMenu
      film={card}
      row="shelf"
      href={filmPath(film.id)}
      playHref={visitor === null ? playPath(film.id) : undefined}
      marks={marks?.menu(film)}
      actions={() =>
        visitor !== null && (
          <VisitorActions title={film.title} className={CARD_ACTION} />
        )
      }
    >
      <a
        href={filmPath(film.id)}
        aria-label={cardLabel(card)}
        className="group block rounded-md font-ui text-fg no-underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-ink"
      >
        <FinderCard menu film={card} priority={priority} heading={heading} />
      </a>
    </CardMenu>
  )
}

/** The card a row ends in: the way to every film of the shelf. */
function SeeAllCard({ shelf }: { shelf: ShelfView }) {
  return (
    <AppLink
      href={shelf.href ?? shelfPath(shelf.slug)}
      aria-label={SHELVES.seeAllLabel(shelf.title)}
      className="group flex aspect-[2/3] flex-col items-center justify-center gap-1 rounded-md border border-line bg-raised p-3 text-center font-ui text-fg no-underline hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-ink"
    >
      <span className="text-title-s underline underline-offset-4">
        {SHELVES.seeAll}
      </span>
      <span className="text-caption text-fg-2 tabular-nums">
        {SHELVES.seeAllCount(shelf.total)}
      </span>
    </AppLink>
  )
}

/** While the engine ranks them: the shelves' shape, and a line for the
 * screen reader. */
function ShelvesLoading() {
  return (
    <div aria-busy="true" className="flex flex-col gap-section font-ui">
      <p role="status" className="sr-only">
        {SHELVES.loading}
      </p>
      <ShelfRowSkeleton />
      <ShelfRowSkeleton />
    </div>
  )
}

// The home, Hoje's landing, in the Sala de cinema (DESIGN.md, #991): the question and "Pedir filme", her Prateleiras
// under it (#654), the latest Sessão she was in with its pending Feedback (or, with none, where it will show) and her
// shows in progress (Continuar assistindo, #520). Before all, "Como foi?" for each open Sessão from before today
// (#546); then, when she is in tonight's open Sessão, its card with the way back, above the question, and no latest
// Sessão further down (#1417).

type ShelvesProps = {
  shelves: Promise<HomeShelves> | HomeShelves
  load?: ShelfLoader
}

/** The shelves once the engine has ranked them. */
function LoadedShelves({ shelves, load }: ShelvesProps) {
  const came = shelves instanceof Promise ? use(shelves) : shelves
  return <Shelves shelves={came} load={load} />
}

/** Her shelves: streamed in while the engine ranks them, or drawn at once
 * when they are known (#1280, #2877). One boundary for both: a new one
 * would show its skeleton as known shelves give way to a promise. */
function HomeShelvesRows(props: ShelvesProps) {
  return (
    <Suspense fallback={<ShelvesLoading />}>
      <LoadedShelves {...props} />
    </Suspense>
  )
}

function HomeStaleSessions({ home }: { home: HomeData }) {
  if (home.stale.length === 0) return null
  return (
    <Suspense fallback={null}>
      <StaleSessions sessions={home.stale} today={home.today} back="/" />
    </Suspense>
  )
}

/** The page: the hero runs past the column, from edge to edge on a wide
 * screen (#2943), and the rest stands in it. */
const PAGE =
  'flex w-full min-w-0 flex-col gap-section overflow-x-clip bg-canvas font-ui text-fg'
const COLUMN =
  'mx-auto flex w-full max-w-page min-w-0 flex-col gap-section px-gutter min-[900px]:max-w-wide'
/** The room over a column that opens the page. */
const TOP = 'pt-6 min-[900px]:pt-10'

/** The setup invitation above the catalog until dismissed. */
function FirstVisit({
  home,
  setup,
  name,
  hero,
  children,
}: {
  home: HomeData
  setup: GuideSetup
  name?: ReactNode
  hero: ReactNode
  children: ReactNode
}) {
  return (
    <main className={PAGE}>
      <div className={cx(COLUMN, TOP)}>
        <Suspense fallback={null}>
          <Guide
            setup={setup}
            person={home.person}
            mcpUrl={home.mcpUrl}
            name={name}
          />
        </Suspense>
      </div>
      {hero}
      <div className={COLUMN}>
        {children}
        <HomeStaleSessions home={home} />
      </div>
    </main>
  )
}

/** Tonight's open Sessão when she is among its Presentes (#1417). */
const tonightOf = ({ latest: s, person, today }: HomeData) =>
  s !== null &&
  s.open &&
  today !== null &&
  s.date === today &&
  s.attendees.some((a) => a.person === person)
    ? { session: s, today }
    : null

/** She has a Sessão, or one still to tell: past the empty box, which never
 * shows with the "Para contar" row. */
const hasSession = ({ latest, stale }: HomeData) =>
  latest !== null || stale.length > 0

/** Her last Sessão; with none, where it will show. */
function LatestOrNone({ home }: { home: HomeData }) {
  const latest = home.latest
  if (!latest) return hasSession(home) ? null : <NoSession />
  return (
    <Suspense fallback={null}>
      <Latest
        who={attendeesOf(latest, home.person)}
        session={latest}
        person={home.person}
        today={home.today}
        covers={home.covers}
        asked={home.stale.some((s) => s.id === latest.id)}
        reactions={home.reactions}
      />
    </Suspense>
  )
}

export type GuideSetup = NonNullable<HomeData['setup']>

type HomeProps = {
  /** Her titles in progress, as the Finder lists them (#2027). */
  unfinished?: readonly HomeFilm[]
  home: HomeData
  fractions?: Record<string, number>
  shelves?: Promise<HomeShelves> | HomeShelves
  /** The ones she last saw, drawn first while `shelves` are on their way. */
  lastShelves?: HomeShelves
  /** Brings more films to a shelf's row near its end (#1479). */
  loadShelf?: ShelfLoader
  /** What the cards and the hero post (#2943, #2968). */
  sends?: CardSends
  /** Her shows; null when the engine cannot say. */
  shows?: ShowsView | null
  /** What the last marking did. */
  showDone?: ShowDone
  /** The guide's question of her name (#926), on the first visit. */
  name?: ReactNode
  /** The Sessões waiting for their Como foi; without it, no "Mais em
   * Hoje" at the end. */
  toTell?: string
}

/** The home's list of her shows under the Finder's row of the Continuar
 * assistindo name (#2027): one heading per name on the page. */
const OWN_SHOWS = 'Suas séries'

function HomeShows({
  shows,
  showDone,
  unfinished = [],
}: {
  shows: ShowsView | null
  showDone?: ShowDone
  /** With the Finder's Continuar assistindo above, the list takes a name
   * of its own. */
  unfinished?: HomeProps['unfinished']
}) {
  const under = homeRows({ shelves: [], unfinished }).length > 0
  if (!shows || (shows.watching.length === 0 && !showDone)) return null
  return (
    <Suspense fallback={null}>
      <ShowProgress
        shows={shows}
        where="inicio"
        done={showDone}
        title={under ? OWN_SHOWS : undefined}
      />
    </Suspense>
  )
}

function HomeInstallInvite() {
  if (useInstallPath() === 'none') return null
  return (
    <Suspense fallback={null}>
      <InstallInvite />
    </Suspense>
  )
}

/** A card's page: a series' at the episode to watch. */
const continueHref = (film: HomeFilm) =>
  film.kind === 'show'
    ? titlePath(film.id, 'show') +
      (film.episode?.episode ? '#' + film.episode.episode : '')
    : filmPath(film.id)

/** Continuar assistindo, the Finder's row (#2027). */
function ContinueWatching({ unfinished = [] }: Pick<HomeProps, 'unfinished'>) {
  const marks = useContext(Marks)
  if (!unfinished.length) return null
  return (
    <Suspense fallback={null}>
      <ContinueRow
        marks={marks}
        unfinished={unfinished}
        href={continueHref}
        labels={REMOVE_CONTINUE}
        onRemove={(film) => removeFromContinue({ ...film, film: film.id })}
      />
    </Suspense>
  )
}

const PENDING_FEEDBACK = {
  label: 'Para contar',
  hint: 'Sessões que esperam o Como foi',
}

/** The title the page opens with, as in the app: the first of Para você,
 * else the first she has. */
const featureOf = (
  { shelves }: HomeShelves,
  unfinished: HomeProps['unfinished'],
) => {
  const feature = homeFeature(homeRows<HomeFilm>({ shelves, unfinished }))
  return feature?.kind === 'recommendation' ? feature : null
}

type RecommendationProps = Pick<HomeProps, 'unfinished'> & {
  shelves: NonNullable<HomeProps['shelves']>
  /** Assistir is the screen's velvet; off beside the first visit's guide. */
  primary?: boolean
}

/** The large recommendation with Assistir (#2830), drawn as the app's and
 * the Casa's. */
function Recommendation({
  shelves,
  unfinished,
  primary,
}: RecommendationProps) {
  const marks = useContext(Marks)
  const resolved = shelves instanceof Promise ? use(shelves) : shelves
  const feature = featureOf(resolved, unfinished)
  if (!feature) return null
  const { film, title } = feature
  return (
    <FinderHero
      frame="column"
      reload={false}
      list={marks?.list}
      primary={primary}
      title={title}
      film={marks?.film(film) ?? film}
      href={film.kind === 'show' ? continueHref(film) : playPath(film.id)}
    />
  )
}

function HomeRecommendation({
  shelves,
  ...props
}: Omit<RecommendationProps, 'shelves'> & Pick<HomeProps, 'shelves'>) {
  if (!shelves) return null
  return (
    <Suspense fallback={<FinderHeroSkeleton />}>
      <Recommendation shelves={shelves} {...props} />
    </Suspense>
  )
}

/** Whether the page opens with a recommendation, whose Assistir takes the
 * velvet. While the shelves are on their way, it does: "Pedir filme" turns
 * velvet only once they came with nothing. */
function useRecommends({ shelves, unfinished }: HomeProps) {
  const [late, setLate] = useState<HomeShelves | null>(null)
  useEffect(() => {
    if (!(shelves instanceof Promise)) return
    let current = true
    void shelves.then((came) => {
      if (current) setLate(came)
    })
    return () => {
      current = false
    }
  }, [shelves])
  if (!shelves) return false
  const known = shelves instanceof Promise ? late : shelves
  return known === null || featureOf(known, unfinished) !== null
}

function HomeCatalog({
  fractions = {},
  shelves,
  loadShelf,
  shows = null,
  unfinished,
  showDone,
}: HomeProps) {
  return (
    <>
      <ContinueWatching unfinished={unfinished} />
      <HomeShows shows={shows} showDone={showDone} unfinished={unfinished} />
      {shelves && (
        <PlaybackFractions value={fractions}>
          <HomeShelvesRows shelves={shelves} load={loadShelf} />
        </PlaybackFractions>
      )}
    </>
  )
}

/** The way to the Sessões waiting for their Como foi, once she has Notas. */
function ToTell({ home, toTell }: Pick<HomeProps, 'home' | 'toTell'>) {
  const told = home.setup === null || hasNotas(home.setup)
  return toTell && told && hasSession(home) ? (
    <LinkList items={[{ href: toTell, ...PENDING_FEEDBACK }]} />
  ) : null
}

/** The home page, for the Dono who is logged in. `shelves` come later
 * than the rest, or with it when the server waited for them; without
 * them, no row. */
export function Home({ sends, ...props }: HomeProps) {
  return (
    <MarkedCards sends={sends}>
      <HomePage {...props} />
    </MarkedCards>
  )
}

function HomePage(given: Omit<HomeProps, 'sends'>) {
  // A read again of the page (a return to Início) brings shelves still on
  // their way: the ones on the screen stay until they arrive (#2710), and
  // the page opens on the last ones she saw (#2877).
  const shelvesNow = useDeferredValue(given.shelves, given.lastShelves)
  const props = { ...given, shelves: shelvesNow }
  const { home, shelves, unfinished, name, toTell } = props
  const setup = home.setup
  const recommends = useRecommends(props)
  const catalog = <HomeCatalog {...props} />
  // A Dono with a Sessão is past the start: the guide is for a new account.
  if (setup !== null && home.latest === null && isFirstVisit(setup))
    return (
      <FirstVisit
        home={home}
        setup={setup}
        name={name}
        hero={
          <HomeRecommendation
            shelves={shelves}
            unfinished={unfinished}
            primary={false}
          />
        }
      >
        <Ask secondary />
        {catalog}
      </FirstVisit>
    )
  const tonight = tonightOf(home)
  return (
    <main className={PAGE}>
      {!tonight && (
        <HomeRecommendation shelves={shelves} unfinished={unfinished} />
      )}
      <div className={cx(COLUMN, (tonight || !recommends) && TOP)}>
        {tonight && (
          <TonightSession
            session={tonight.session}
            person={home.person}
            today={tonight.today}
          />
        )}
        <Ask secondary={tonight !== null || recommends} />
        {catalog}
        <HomeStaleSessions home={home} />
        {/* Tonight's card above already shows it (#1417). */}
        {!tonight && <LatestOrNone home={home} />}
        <HomeInstallInvite />
        <ToTell home={home} toTell={toTell} />
      </div>
    </main>
  )
}
