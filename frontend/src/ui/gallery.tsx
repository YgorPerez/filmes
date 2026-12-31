import { QueryClientContext } from '@tanstack/react-query'
import { kindFields, singleKind } from '@filmes/finder/kind-choices'
import { cardLabel } from '@filmes/finder/home'
import { cinemaTabPath, seasonPath } from '#/content/paths'
import { TitleSearch } from '@filmes/finder/title-search'
import { EXPLORE_WORDS } from '@filmes/finder/explore-words'
import {
  filtersOn,
  shelfChoices,
  sortChoices,
} from '@filmes/finder/explore-chrome'
import {
  type GallerySearch,
  galleryHref,
  searchOnly,
  type NominationSession,
  similarPath,
} from '#/content/gallery-search'
import { useSorts, useVisitorSignIn } from './visitor-sign-in'
import { VisitorActions } from './open-page'
import {
  GALLERY,
  useNominations,
  type Nominations,
  type SendNominate,
  titleWords,
} from './gallery-query'
import {
  type HrefOf,
  GalleryQuickFilters,
  Warnings,
  PendingResults,
  ResultsHeader,
  type GoSearch,
  GalleryFilters,
} from './gallery-filters'
import { AppLink, IconButton } from './ds/button'
import {
  createContext,
  useContext,
  useRef,
  type ReactNode,
  useEffect,
  useEffectEvent,
  useState,
} from 'react'
import type { GalleryView, GalleryFilm } from '#/platform/people'
import { GridRate, useRateTap } from './grid-rate'
import {
  DisplayButton,
  ExploreHeader,
  GridRateLink,
  RateLink,
  FiltersButton,
  HighlightChips,
  KindChips,
  ShelfChips,
  ChipLink,
} from './explore-header'
import { buttonClass, CARD_ACTION, MENU_LABEL } from './ds/button-class'
import { TextField } from './ds/field'
import { useHydrated } from './post-form'
import { weekdayDate } from './dates'
import { CARD_LINK, FinderCard } from './ds/finder-card'
import { CardMenu } from './ds/card-menu'
import { sameRead, useCardMarks, type CardSends } from './card-marks'
import { takeSheet } from './kept-sheet'
import { LINK_WORDS } from './link-words'
import { EmptyState } from './ds/notice'
import { LoadMore, VirtualGrid } from './ds/virtual-grid'
import {
  preloadTitlePage,
  preloadTitleSheet,
  TitleSheetAhead,
  titleIntent,
} from './title-ahead'
import { usePosterGrid, usePosterImage } from './poster-grid'
import { whenRests } from './when-rests'
import type { MorePages } from './feed'

/** Ordenar, beside Filtros (#2942). A visitor has no Nota prevista
 * (#2061). */
function GalleryDisplay({
  search,
  go,
  hrefOf = galleryHref,
}: {
  search: GallerySearch
  go?: (next: GallerySearch) => void
  hrefOf?: HrefOf
}) {
  return (
    <DisplayButton
      choices={sortChoices(search, useSorts())}
      go={go}
      hrefOf={hrefOf}
    />
  )
}

// The Galeria's Indicação (#567): in a poster's ⋯ menu, one row per open Session where she is a Presente, which
// nominates the film for it (#506); with no open Session, "O que assistir parecido com este?", the form with the Parecido filled
// (#473).

/** The menu's rows: a Session each, or "O que assistir parecido com este?". */
function NominateRows({
  film,
  sessions,
  onNominate,
}: {
  film: GalleryFilm
  sessions: ReadonlyArray<NominationSession>
  /** Nominates it for a Session; none before the script. */
  onNominate?: (session: string) => void
}) {
  if (sessions.length === 0)
    return (
      <AppLink href={similarPath(film)} className={CARD_ACTION}>
        {EXPLORE_WORDS.similar[film.anime ? 'anime' : (film.kind ?? 'film')]}
      </AppLink>
    )
  if (!onNominate) return null
  return (
    <div
      role="group"
      aria-labelledby={`indicar-${film.id}`}
      className="flex flex-col gap-2"
    >
      <p id={`indicar-${film.id}`} className={MENU_LABEL}>
        {GALLERY.nominate}
      </p>
      {sessions.map((session) => (
        <button
          key={session.id}
          type="button"
          onClick={() => onNominate(session.id)}
          className={CARD_ACTION}
        >
          {GALLERY.nominateTo(weekdayDate(session.date), session.others)}
        </button>
      ))}
    </div>
  )
}

// A poster of the Galeria (#556, #562, redrawn in #992): the one title
// card (`FinderCard`, #2718) that opens the film's page (`/filme/<id>`),
// with the "Já vi" seal and her Nota, and Início's menu (`CardMenu`, #2968),
// which ends in the Indicação (#567, `NominateRows`). With the JavaScript, a
// tap on the poster opens the film's sheet over the grid (#990,
// `FilmSheetHost`).

/** The address of a title's page (#2713): a mixed grid holds both kinds. */
const pathOf = (
  film: { id: string; kind?: 'film' | 'show' },
  season?: number,
) => seasonPath(film.id, film.kind ?? 'film', season)

/** The row's own actions in a card's sheet (#2718, #2968): the Indicação
 * (#567), or, for a visitor, the ways to Entrar. */
function PosterActionRows({
  film,
  close,
}: {
  film: GalleryFilm
  close: () => void
}) {
  const { live, sessions, nominations } = useContext(PosterActions)!
  if (useVisitorSignIn() !== null)
    return <VisitorActions title={film.title} className={CARD_ACTION} />
  if (!sessions) return null
  return (
    <NominateRows
      film={film}
      sessions={sessions}
      onNominate={
        live
          ? (session) => {
              close()
              void nominations.nominate(film, session)
            }
          : undefined
      }
    />
  )
}

type GalleryPosterProps = {
  cinema?: boolean
  film: GalleryFilm
  n: number
  anchor?: string
  date?: string
  place?: string
  /** The season it opens the show at (#4085). */
  season?: number
}

export function GalleryPoster({ anchor, ...props }: GalleryPosterProps) {
  const { marks } = useContext(PosterActions)!
  const { film } = props
  const card = marks?.film(film) ?? film
  const visitor = useVisitorSignIn() !== null
  return (
    <div id={anchor} className="relative min-w-0 font-ui text-fg">
      <CardMenu
        film={card}
        row="explorar"
        href={pathOf(film, props.season)}
        playHref={
          visitor || film.kind === 'show'
            ? undefined
            : pathOf(film) + '#continuar'
        }
        marks={marks?.menu(film)}
        actions={(close) => <PosterActionRows film={film} close={close} />}
      >
        <GalleryPosterLink {...props} film={card} />
      </CardMenu>
    </div>
  )
}

function GalleryPosterLink({
  cinema,
  date,
  place,
  season,
  film,
  n,
}: Omit<GalleryPosterProps, 'anchor'>) {
  const { openFilm } = useContext(PosterActions)!
  const { mark, open, link } = useRateTap(
    film,
    cinema ? undefined : () => openFilm(film.id),
  )
  const client = useContext(QueryClientContext)
  const card = mark === undefined ? film : { ...film, seen: mark }
  const sizes = usePosterImage()
  return (
    <AppLink
      href={cinema ? cinemaTabPath(film.id) : pathOf(film, season)}
      {...link}
      // On a cinema card the tap opens the page, which the router reads ahead.
      {...(cinema ? undefined : titleIntent(client, film.id))}
      data-card-title={film.title}
      aria-label={[cardLabel(card), date, place].filter(Boolean).join(', ')}
      className={CARD_LINK}
    >
      <FinderCard
        menu
        film={card}
        open={open}
        priority={n === 1}
        sizes={sizes}
        release={date ? { date, place } : undefined}
      />
    </AppLink>
  )
}

/** The foot of the screen where an open strip or a refusal sits: the
 * raised tone, the sheet's rounded top, over the safe area. */
export const FOOT =
  'sticky bottom-0 z-10 -mx-gutter flex flex-col gap-3 rounded-t-lg border-x border-t border-line bg-raised px-gutter pt-3 pb-sheet-foot font-ui text-fg min-[900px]:mx-0'

// Each editorial shelf toggles its own filter and keeps the others, search and order.
// On the phone the row scrolls sideways
// under the Filmes · Séries switch (#992); the shelf on now sits on the velvet's tint with a check, said by
// `aria-current` too. From 900px the row wraps; below, a mouse drags it (shadcn's Carousel, #1337). The rating mode
// (#1508) links them to its own page (`hrefOf`) and puts its Sagas shelf first (`lead`).

/** A shelf of the page's own, before the editorial ones. */
type LeadShelf = {
  readonly label: string
  readonly href: string
  readonly current: boolean
  readonly go?: () => void
}

// Explorar's search box (#1478): the title search over the grid. It adds to the filters on, and filters the grid as
// she types, a beat after the last key, in place (`go`, which replaces the address, so Back leaves Explorar instead
// of walking each letter). The rating mode (#1508) keeps it on its own page.

/** How long the grid waits after the last key. */
const TYPE_DELAY = 300

/** How long what a search found stands before the title page's files come: its
 * posters, and the next letters' search, go first. */
const FOUND_REST = 500

/** The text in the box: hers while she types; the address's when it
 * changes from elsewhere (the kind's switch, "buscar sem os filtros"). */
function useBoxText(q: string) {
  const [text, setText] = useState(q)
  const [seen, setSeen] = useState(q)
  if (seen !== q) {
    setSeen(q)
    setText(q)
  }
  return [text, setText] as const
}

export function GalleryTitleSearch({
  field,
}: {
  field: ReturnType<typeof useTitleSearch>
}) {
  const { text, type, send, clear } = field
  return (
    <form
      role="search"
      className="flex min-w-0 flex-1 items-end gap-1"
      onSubmit={(event) => {
        event.preventDefault()
        send(text)
      }}
    >
      <div className="min-w-0 flex-1">
        <TitleSearch value={text} change={type} submit={send}>
          {(field) => (
            <TextField
              type="search"
              name="q"
              icon="search"
              label={field.label}
              hideLabel
              placeholder={field.placeholder}
              autoComplete="off"
              enterKeyHint="search"
              onFocus={() => void afterPaint(preloadTitleSheet)}
              value={field.value}
              onChange={(event) => field.change(event.target.value)}
              onKeyDown={(event) => {
                // Enter searches at once, without waiting for the pause.
                if (event.key !== 'Enter') return
                event.preventDefault()
                field.search(event.currentTarget.value)
              }}
            />
          )}
        </TitleSearch>
      </div>
      {text !== '' && (
        <IconButton
          icon="close"
          label={EXPLORE_WORDS.clearSearch}
          onClick={clear}
        />
      )}
    </form>
  )
}

/** Runs once what changed is on the screen, as the frame after it begins; the
 * answer calls it off. */
function afterPaint(run: () => void) {
  let timer: ReturnType<typeof setTimeout>
  let frame = requestAnimationFrame(() => {
    frame = requestAnimationFrame(() => {
      timer = setTimeout(run)
    })
  })
  return () => {
    cancelAnimationFrame(frame)
    clearTimeout(timer)
  }
}

export function useTitleSearch(
  search: GallerySearch,
  go: (next: GallerySearch) => void,
) {
  const [text, setText] = useBoxText(search.q ?? '')
  const [waiting, setWaiting] = useState<{ value: string; clear?: true }>()
  const send = (value: string) => {
    setWaiting(undefined)
    const { q: _q, ...rest } = search
    const q = value.trim()
    go(q === '' ? rest : { ...rest, q })
  }
  // With the filters on when the wait ends, not when she typed.
  const sendLate = useEffectEvent(send)
  useEffect(() => {
    if (waiting === undefined) return
    const run = () => sendLate(waiting.value)
    if (waiting.clear) return afterPaint(run)
    const timer = setTimeout(run, TYPE_DELAY)
    return () => clearTimeout(timer)
  }, [waiting])
  const type = (value: string) => {
    setText(value)
    setWaiting({ value })
  }
  // The empty box shows first: the whole list takes longer to draw.
  const clear = () => {
    setText('')
    setWaiting({ value: '', clear: true })
  }
  return { text, type, send, clear }
}

// Explorar is the Galeria (#556, map #452; #1478): the whole Catálogo as
// a grid of tapes, each opening the film's sheet (#990), under Explorar's
// tabs (Catálogo, Lançamentos, Chegou). On top, the title search, which
// adds to the filters, and Filmes · Séries beside it (on the phone too,
// #1599, with the phone's tighter gaps, so the first poster sits in the
// first half of a 390×844 screen); then the Destaques, a row of chips; then the bar that sticks to
// the top, with Mais filtros first and the five quick filters, one row
// that scrolls sideways on the phone (#1558), and the chips of what is
// on. Ordenar (#2942), beside Filtros, holds the order and the size of the
// posters. The filters live in the address, so a filtered
// Galeria is a link, and a change applies at once. Over the covers, the
// people the search finds, and under the
// Nota prevista order, which films it ranks. The grid grows
// as it scrolls (#894): the next page comes when its end nears the
// screen, and only the rows near the screen are drawn. "Mais filmes" at
// the foot asks for the page by hand, by keyboard, and puts the focus on
// its first poster. A change of filters keeps the page (#1040): while the
// new list comes, the count and the grid are skeletons, and the rest
// stays. The bar that sticks takes the whole width, on the canvas, so the
// posters pass under it.

/** The anchor of the `n`th poster, from 1: the focus after "Mais filmes". */
const posterAnchor = (n: number) => `filme-${n}`

/** "Mais filmes" (or "Mais séries", `more`), or "Procurar mais" when the
 * streaming filter stopped at the reach before the page was full (#559). */
const moreWords = (stopped: boolean, more: string) => ({
  more: stopped ? GALLERY.lookMore : more,
  loading: GALLERY.loadingMore,
  failed: GALLERY.moreFailed,
})

type GridProps = {
  films: GalleryView['films']
  /** "Filmes" or "Séries". */
  label: string
  /** The poster whose link takes the focus once it is on the page: the
   * first one "Mais filmes" added. */
  focusOn: number | null
  /** The end of the grid nears the screen. */
  onEnd?: () => void
  /** The poster of another page than Explorar's (#3817). */
  poster?: (film: GalleryFilm, n: number) => ReactNode
}

/** The poster "Mais filmes" asked for, once: the virtual grid draws its
 * row a frame or two after the page arrives, so wait for it (#1041). */
function useFocusPoster(films: readonly unknown[], focusOn: number | null) {
  const focused = useRef<number | null>(null)
  useEffect(() => {
    if (focusOn === null || focused.current === focusOn) return
    if (focusOn > films.length) return
    let frame = 0
    const tries = { left: 60 }
    const attempt = () => {
      const target = document.querySelector<HTMLElement>(
        `#${posterAnchor(focusOn)} a`,
      )
      if (target) {
        focused.current = focusOn
        target.focus()
      } else if (tries.left-- > 0) frame = requestAnimationFrame(attempt)
    }
    attempt()
    return () => cancelAnimationFrame(frame)
  }, [films, focusOn])
}

const PosterActions = createContext<
  | (ReturnType<typeof usePosterActions> &
      Pick<GalleryScreenProps, 'sessions'> & { openFilm: (id: string) => void })
  | null
>(null)

function Grid({ films, label, focusOn, onEnd, poster }: GridProps) {
  useFocusPoster(films, focusOn)
  const grid = usePosterGrid()
  return (
    <VirtualGrid
      items={films}
      keyOf={(film) => film.id}
      {...grid}
      onEnd={onEnd}
      label={label}
      className="poster-grid relative"
      renderItem={(film, i) =>
        poster ? (
          <div id={posterAnchor(i + 1)} className="min-w-0">
            {poster(film, i + 1)}
          </div>
        ) : (
          <GalleryPoster film={film} n={i + 1} anchor={posterAnchor(i + 1)} />
        )
      }
    />
  )
}

/** A link that, with the JavaScript (`go`), goes there without loading
 * the page again. */
function GoLink({
  href,
  go,
  className,
  children,
}: {
  href: string
  go?: () => void
  className: string
  children: ReactNode
}) {
  return (
    <AppLink
      href={href}
      onClick={
        go &&
        ((event) => {
          event.preventDefault()
          go()
        })
      }
      className={className}
    >
      {children}
    </AppLink>
  )
}

/** What an empty list says, and the search its button goes to. */
function emptyWords(
  search: GallerySearch,
  stopped: boolean,
  page?: ResultsPage,
) {
  // A search with filters on, nothing left: the search alone (#1478).
  if (search.q !== undefined && filtersOn(search) > 0 && !stopped)
    return {
      icon: 'search',
      title: GALLERY.searchEmpty(search.q),
      hint: GALLERY.searchEmptyHint,
      action: GALLERY.searchWithoutFilters,
      target: searchOnly(search),
    } as const
  const words = titleWords(search)
  // With no filter to drop, what leaves nothing is the kinds (#3172).
  const kinds = filtersOn(search) > 0 || search.q ? kindFields(search) : {}
  return {
    icon: 'filter',
    title: stopped ? GALLERY.emptySoFar : words.empty,
    hint: stopped
      ? GALLERY.emptySoFarHint
      : (page?.emptyHint ?? words.emptyHint),
    action: GALLERY.clear,
    target: page?.cleared ?? kinds,
  } as const
}

/** No film on the page, and the way back to the whole Galeria of its
 * kind; under a streaming service that stopped at the reach, none found
 * yet. */
function Empty({
  search,
  stopped,
  go,
  page,
}: {
  search: GallerySearch
  stopped: boolean
  go?: (next: GallerySearch) => void
  page?: ResultsPage
}) {
  const words = emptyWords(search, stopped, page)
  return (
    <EmptyState
      icon={words.icon}
      title={words.title}
      action={
        <GoLink
          href={(page?.hrefOf ?? galleryHref)(words.target)}
          go={go && (() => go(words.target))}
          className={buttonClass({ variant: 'secondary' })}
        >
          {words.action}
        </GoLink>
      }
    >
      {words.hint}
    </EmptyState>
  )
}

/** The people the title search finds (#1478), each a link to her page
 * with her main role, in a small row over the covers. */
function PeopleRow({ people }: { people: GalleryView['people'] }) {
  if (people === undefined || people.length === 0) return null
  return (
    <nav
      aria-label={GALLERY.people}
      className="-mx-gutter overflow-x-auto px-gutter"
    >
      <ul className="flex gap-2">
        {people.map((person) => (
          <li key={person.id} className="shrink-0">
            <AppLink
              href={`/nome/${person.id}`}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line bg-raised px-3.5 text-control-s text-fg no-underline hover:border-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
            >
              <span className="font-bold">{person.name}</span>
              <span className="text-fg-2">{LINK_WORDS[person.role]}</span>
            </AppLink>
          </li>
        ))}
      </ul>
    </nav>
  )
}

function Unavailable() {
  return (
    <Page>
      <EmptyState icon="alert" title={GALLERY.unavailable}>
        {GALLERY.unavailableHint}
      </EmptyState>
    </Page>
  )
}

/** The screen's column, on the design system's canvas. */
function Page({ children }: { children: ReactNode }) {
  return (
    <div className="bg-canvas font-ui text-fg">
      <main className="mx-auto flex w-full max-w-page flex-col gap-group px-gutter pt-4 min-[560px]:gap-4 min-[900px]:max-w-wide min-[900px]:pt-6">
        {children}
      </main>
    </div>
  )
}

/** What the posters post, and whether the script is on to nominate. */
function usePosterActions(
  sends: CardSends | undefined,
  sendNominate: SendNominate | undefined,
) {
  const hydrated = useHydrated()
  return {
    live: hydrated && sendNominate !== undefined,
    marks: useCardMarks(sends, sameRead),
    nominations: useNominations(sendNominate),
  }
}

/** The foot of the screen: the Indicação's reply. */
function Foot({ reply }: Pick<Nominations, 'reply'>) {
  if (reply === null) return null
  return (
    <div data-action-bar="" className={FOOT}>
      <p role="status" className="text-body-m font-semibold">
        {reply}
      </p>
    </div>
  )
}

/** Another page than Explorar whose titles these are (#3817). */
type ResultsPage = {
  readonly hrefOf: HrefOf
  /** Its query with every filter off, for a list they leave empty. */
  readonly cleared: GallerySearch
  /** Under the list they leave empty. */
  readonly emptyHint: string
  /** A filter or a kind is on: the count is not the page's own. */
  readonly narrowed: boolean
  readonly poster: NonNullable<GridProps['poster']>
}

function cinemaPoster(film: GalleryFilm, n: number) {
  return <GalleryPoster cinema film={film} n={n} />
}

type ResultsProps = {
  gallery: GalleryView
  search: GallerySearch
  go?: (next: GallerySearch) => void
  more?: MorePages
  page?: ResultsPage
}

export function Results({ gallery, search, go, more, page }: ResultsProps) {
  const [focusOn, setFocusOn] = useState<number | null>(null)
  const stopped = gallery.streaming?.stopped === true
  const words = titleWords(search)
  // Scrolling asks for the next page, but not past a streaming page that
  // stopped at the reach (each looks up 200 films), nor again after one
  // that failed: those wait for the button.
  const auto = more && !stopped && !more.failed ? more.more : undefined
  const found = gallery.films.length > 0 ? search.q : undefined
  useEffect(() => {
    if (found === undefined) return
    const timer = setTimeout(preloadTitlePage, FOUND_REST)
    return () => clearTimeout(timer)
  }, [found])
  return (
    <section
      aria-label={words.list}
      className="flex min-w-0 flex-col gap-3 min-[560px]:gap-4"
    >
      <PeopleRow people={gallery.people} />
      {page?.narrowed !== false && (
        <ResultsHeader gallery={gallery} search={search} />
      )}
      <Warnings warnings={gallery.warnings ?? []} />
      {gallery.films.length === 0 ? (
        <Empty search={search} stopped={stopped} go={go} page={page} />
      ) : (
        <Grid
          films={gallery.films}
          label={words.list}
          focusOn={focusOn}
          onEnd={auto}
          poster={page?.poster ?? (search.cinema ? cinemaPoster : undefined)}
        />
      )}
      {gallery.more && more && (
        <LoadMore
          loading={more.loading}
          failed={more.failed}
          skeletons={stopped ? 0 : 4}
          words={moreWords(stopped, words.more)}
          onMore={() => {
            setFocusOn(gallery.films.length + 1)
            more.more()
          }}
        />
      )}
    </section>
  )
}

type CatalogFiltersProps = {
  cinemas?: boolean
  children?: ReactNode
  rating?: {
    person: string
    keep: Record<string, string>
    hrefOf: HrefOf
    lead: LeadShelf
    /** Explorar's address of the query, with Dar notas off (#1803). */
    explore: string
  }
  gallery: GalleryView
  search: GallerySearch
  onSearch: GoSearch | undefined
  arrivals: boolean
}

function CinemaChips({
  search,
  onSearch,
  owner,
}: Pick<CatalogFiltersProps, 'search' | 'onSearch'> & { owner: boolean }) {
  const { cinema, ...rest } = search
  const next: GallerySearch = cinema ? rest : { ...search, cinema: 'sim' }
  return (
    <>
      <ChipLink
        href={galleryHref(next)}
        on={!!cinema}
        current="true"
        go={onSearch && (() => onSearch(next))}
      >
        No cinema
      </ChipLink>
      {owner && (
        <ChipLink href="/cinemas" on={false}>
          Cinemas
        </ChipLink>
      )}
    </>
  )
}

/** Explorar's header (#2715), Dar notas' too: the search with Filtros and
 * Ordenar, then the mode's link and one row of chips (`ExploreHeader`): the
 * kind, the Destaques, the quick filters and what is on. In Dar notas the
 * Sagas shelf leads the Destaques; with it open the row has no filter, as
 * under any Destaque that is a list of its own. */
export function CatalogFilters({
  rating,
  gallery,
  search,
  onSearch,
  arrivals,
  children,
  cinemas = false,
}: CatalogFiltersProps) {
  const apply = onSearch ?? (() => undefined)
  const field = useTitleSearch(search, (next) => apply(next, true))
  const { options } = gallery
  const visitor = useVisitorSignIn() !== null
  return (
    <>
      <GalleryFilters
        options={options}
        search={search}
        onSearch={apply}
        rating={rating}
        opener={(open, band) => (
          <ExploreHeader
            search={
              <>
                <GalleryTitleSearch field={field} />
                <FiltersButton on={filtersOn(search)} onOpen={() => open()} />
                <GalleryDisplay
                  search={search}
                  go={onSearch}
                  hrefOf={rating?.hrefOf}
                />
              </>
            }
            rate={
              rating ? <RateLink href={rating.explore} on /> : <GridRateLink />
            }
            row={catalogRow({
              cinemaLink: cinemas && (
                <CinemaChips
                  search={search}
                  onSearch={onSearch}
                  owner={!visitor}
                />
              ),
              search,
              onSearch,
              rating,
              arrivals,
              options,
              marks: !visitor,
              band,
              openFacet: open,
            })}
          />
        )}
      />
      {children}
    </>
  )
}

/** The chip row's parts (`EXPLORE_ROW`): with the Sagas shelf open, no
 * filter, and each kind leads back to the grid. */
function catalogRow({
  cinemaLink,
  search,
  onSearch,
  rating,
  arrivals,
  options,
  marks,
  band,
  openFacet,
}: Pick<CatalogFiltersProps, 'search' | 'onSearch' | 'rating' | 'arrivals'> & {
  cinemaLink: ReactNode
  options: GalleryView['options']
  marks: boolean
  band: ReactNode
  openFacet: (facet: string) => void
}) {
  const sagas = rating?.lead.current === true
  const hrefOf = rating?.hrefOf ?? galleryHref
  const lead = rating?.lead
  return {
    kinds: (
      <KindChips search={search} none={sagas} hrefOf={hrefOf} go={onSearch} />
    ),
    // A title search has no Destaques on the web, as before.
    highlights: search.q ? (
      cinemaLink
    ) : (
      <HighlightChips lists={!rating} arrivals={arrivals}>
        {cinemaLink}
        {lead && (
          <ChipLink href={lead.href} on={lead.current} go={lead.go}>
            {lead.label}
          </ChipLink>
        )}
        <ShelfChips
          choices={shelfChoices(search, options.topRated.size).map(
            // Over the Sagas no filter is on.
            (choice) =>
              sagas ? { ...choice, on: false, state: undefined } : choice,
          )}
          hrefOf={hrefOf}
          go={onSearch}
        />
      </HighlightChips>
    ),
    quick: !sagas && (
      <GalleryQuickFilters
        options={options}
        search={search}
        go={onSearch}
        hrefOf={rating?.hrefOf}
        marks={marks}
        openFacet={openFacet}
      />
    ),
    active: !sagas && band,
  }
}

type GalleryScreenProps = {
  cinemas?: boolean
  sheet?: { film?: string; onOpen: (id: string) => void; onClose: () => void }
  /** Null when the engine cannot run here. */
  gallery: GalleryView | null
  /** The next page; none, the grid holds what it has. */
  more?: MorePages
  /** The filters changed and their list is on its way: `gallery` is the
   * last one's, for the header; the grid waits. */
  pending?: boolean
  search: GallerySearch
  onSearch?: GoSearch
  /** Explorar's Chegou tab: one of her Casas has Serviços (#1419). */
  arrivals?: boolean
  /** What the posters' sheets post (#2968); none for a visitor. */
  sends?: CardSends
  /** The open Sessions where she is a Presente (#567). */
  sessions?: ReadonlyArray<NominationSession>
  /** Posts a poster's Indicação (#567); none, no Session rows. */
  sendNominate?: SendNominate
}

function CinemaGuide() {
  const visitor = useVisitorSignIn() !== null
  return (
    <p className="font-ui text-caption text-fg-2">
      Inclui pré-vendas.{' '}
      {!visitor && (
        <AppLink
          className="text-brand-ink underline"
          href="/cinemas?programacao=toda"
        >
          Ver também os filmes fora do Catálogo
        </AppLink>
      )}
    </p>
  )
}

export function GalleryScreen({
  sheet,
  gallery,
  more,
  pending = false,
  search,
  onSearch,
  sends,
  sessions,
  sendNominate,
  arrivals = false,
  cinemas = false,
}: GalleryScreenProps) {
  if (gallery === null) return <Unavailable />
  // The sheet's kind is the title's own: a page may hold both (#2713).
  const cardOf = (id: string) => gallery.films.find((item) => item.id === id)
  const kindOf = (id: string) =>
    cardOf(id)?.kind ?? (singleKind(search) === 'serie' ? 'show' : 'film')
  return (
    <FilmSheetHost
      sheet={sheet}
      sends={sends}
      sendNominate={sendNominate}
      sessions={sessions}
      kind={kindOf}
      name={(id) => cardOf(id)?.title}
    >
      <CatalogFilters
        cinemas={cinemas}
        gallery={gallery}
        search={search}
        onSearch={onSearch}
        arrivals={arrivals}
      >
        <div className="flex flex-col gap-3 min-[560px]:gap-4">
          {search.cinema && cinemas && <CinemaGuide />}
          {pending ? (
            <PendingResults label={titleWords(search).list} />
          ) : (
            <Results
              gallery={gallery}
              search={search}
              go={onSearch}
              more={more}
            />
          )}
        </div>
      </CatalogFilters>
    </FilmSheetHost>
  )
}

/** The film sheet for the posters under it (#990), of the
 * `kind` the screen lists, or of each title's own when the screen mixes
 * them (#2713). */
export function FilmSheetHost({
  sends,
  sendNominate,
  sessions,
  sheet,
  kind,
  name,
  season,
  children,
}: Pick<GalleryScreenProps, 'sends' | 'sendNominate' | 'sessions' | 'sheet'> & {
  kind?: 'film' | 'show' | ((id: string) => 'film' | 'show')
  /** What the card says each title is called, for the sheet to say it
   * while it reads. */
  name?: (id: string) => string | undefined
  /** The season each show opens at (#4085); none, hers. */
  season?: (id: string) => number | undefined
  children: ReactNode
}) {
  const actions = usePosterActions(sends, sendNominate)
  const [local, setFilm] = useState<string | null>(null)
  const controlled = sheet !== undefined
  const film = controlled ? (sheet.film ?? null) : local
  // Not at the first scroll, where its files would compete with the list's.
  useEffect(() => whenRests(preloadTitleSheet), [])
  // Back from a name in the sheet (#1534) opens it again on the film.
  // Search already restores the sheet from history. Consume the saved
  // copy without reopening it when Back clears the search entry.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const kept = takeSheet(sheet?.film)
      // Search uses history even for the closed sheet. After a cancelled
      // name link, consume its saved film without reopening it on Back.
      if (kept && !controlled) setFilm(kept.film)
    })
    return () => cancelAnimationFrame(frame)
  }, [controlled, sheet?.film])
  return (
    <PosterActions.Provider
      value={{ ...actions, sessions, openFilm: sheet?.onOpen ?? setFilm }}
    >
      <Page>
        {children}
        <Foot reply={actions.nominations.reply} />
        {useContext(GridRate)?.foot}
      </Page>
      {film !== null && (
        <TitleSheetAhead
          key={film}
          id={film}
          name={name?.(film)}
          kind={typeof kind === 'function' ? kind(film) : kind}
          season={season?.(film)}
          onClose={sheet?.onClose ?? (() => setFilm(null))}
        />
      )}
    </PosterActions.Provider>
  )
}
