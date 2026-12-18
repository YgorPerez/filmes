import { rateModeSubmit, rateSubmit } from '#/content/people-mutations'
import { MutationForm } from '#/ui/post-form'
import {
  ratingField,
  type RatingRefusal,
  seenField,
  RATING_MODE_PATH,
  RATING_MODE_SEND,
  ratingModeHref,
  exploreModeHref,
  ratingFilters,
  ratingChange,
  type RatingModeSearch,
  type GallerySearch,
} from '#/content/gallery-search'
import {
  GALLERY_RATING,
  GALLERY,
  galleryViewOf,
  ratingModeQuery,
} from './gallery-query'
import { useListPages } from './social-queries'
import { useOwnerSagas } from './my-taste-queries'
import { Button, AppLink } from './ds/button'
import type { FilmMatch, FilmCard, RatingQueue } from '@filmes/engine'
import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from 'react'
import { RATINGS_PATH, MY_TASTE, filmRatingPath } from '#/content/paths'
import type {
  SearchAnswer,
  GalleryView,
  RatingModeView,
} from '#/platform/people'
import {
  CATALOG_SEARCH,
  filmOptions,
  useSearchCovers,
  filmItem,
  foundTitle,
  searchFilms,
} from './film-search'
import { CatalogSearch, SagaPicker } from './film-lookup'
import { CatalogCombobox, SearchResultRow } from './catalog-combobox'
import {
  useHydrated,
  MutationForm as GalleryRatingMutationForm,
} from './post-form'
import {
  useMutationSubmit,
  type Answered,
  usePostedFeedback,
  useBeforeUnload,
  useLeaveQuestion,
} from './mutation-submit'
import { RatingDisc } from './people'
import { RatingScale } from './rating-scale'
import {
  RATINGS,
  lastTaken,
  loadDraft,
  parseDraft,
  saveDraft,
  sending,
  settle,
  storedDraft,
  subscribeDraft,
  undoLast,
  withoutRating,
  withRating,
  type Draft,
} from './import-status'
import { Chip } from './ds/chip'
import { ExploreTabs } from './explore-tabs'
import { Screen, PageHeader, ScreenBackLink } from './ds/page-head'
import { PosterCover, TapeCase, FilmTitle } from './ds/film-cover'
import {
  Alert,
  Meta,
  PlainNotice,
  PostFailed,
  ActionForm,
  Submit,
  ActionTextField,
} from './person-parts'
import { buttonClass } from './ds/button-class'
import { BACK_TO_EXPLORE } from './dates'
import { useHydrated as useRouterHydrated } from '@tanstack/react-router'
import { BringTaste } from './install-sheet'
import { BRING_TASTE } from './session-actions'
import { FoldRow } from './ds/fold-row'
import { openStorage } from './billboard-marks'
import {
  CatalogFilters,
  ResultsHeader,
  Warnings,
  ModeSwitch,
  FOOT,
  GALLERY_SIZES,
  SeenSeal,
} from './gallery'
import { RatingStrip } from './rating-strip'
import { cx } from './ds/cx'
import { Select } from './ds/field'
import { EmptyState, Notice } from './ds/notice'
import { LoadMore, VirtualGrid } from './ds/virtual-grid'
import { Poster as PosterImage } from './ds/poster'
import type { MorePages } from './feed'
import { useBack } from './came-from'
import { PERSON_CHILD_AGE } from './account-labels'

// The pending count of the Galeria's rating mode (#569) and its Pronto: a POST form that carries the draft,
// `nota.<tt…>` for each Nota and `visto.<tt…>` for each "Vi, sem nota", to `action`, which writes it all in one
// commit. A piece of its own, so the per-Session "Quem já viu?" grid (#543) can take it. Dar notas shows it only with
// something to save, her Notas' count under it (#1558).

/** The films the Dono marked, not written yet: a Nota or "seen". */
type PendingDraft = Readonly<Record<string, number | 'seen'>>

function RatingPending({
  draft,
  action,
  onSend,
  saga = 0,
  progress,
}: {
  draft: PendingDraft
  /** The opened saga's films, waiting for the saga's own Gravar (#1513). */
  saga?: number
  /** Where Pronto posts, with the page's query. */
  action: string
  /** Pronto is on its way: leaving no longer loses anything. */
  onSend?: () => void
  /** Her Notas against the ruler's minimum, under the count (#1558): on
   * Dar notas, the count moves here while something waits. */
  progress?: string
}) {
  const entries = Object.entries(draft)
  const seen = entries.filter(([, value]) => value === 'seen').length
  return (
    <MutationForm
      submit={rateModeSubmit}
      values={Object.fromEntries(
        entries.map(([film, value]) =>
          value === 'seen'
            ? [seenField(film), 'sim']
            : [ratingField(film), value],
        ),
      )}

      action={action}
      onSubmit={onSend}
      className="flex items-center justify-between gap-md"
    >
      <div className="flex min-w-0 flex-col">
        <p
          aria-live="polite"
          className="font-display text-row-title tabular-nums"
        >
          {GALLERY_RATING.pending(entries.length - seen, seen, saga)}
        </p>
        {progress !== undefined && (
          <p className="text-caption text-fg-2 tabular-nums">{progress}</p>
        )}
      </div>
      {/* One line at 390px, the count beside the word (#1977). */}
      <Button
        type="submit"
        disabled={entries.length === 0}
        className="shrink-0 whitespace-nowrap tabular-nums"
      >
        {GALLERY_RATING.done} ({entries.length})
      </Button>
    </MutationForm>
  )
}

// Dar notas's Catálogo search (#923): with the JavaScript, the Catálogo combobox (#924), each film with her Nota; the
// film picked opens the 1–10 scale under the field: a tap puts the Nota in the draft, with no reload, so the page
// stays where she was, and the field takes the focus back. Before it, the GET form whose pick opens the film on the
// card (`?filme=`).

/** A film of the results, as the draft keeps it. */
type SearchedFilm = {
  readonly id: string
  readonly title: string
  readonly year: number | null
}

/** Her Notas of some films, 1 to 10: the route's server function; none in
 * the tests and the stories that leave the server alone. */
export type LoadRatings = (
  ids: readonly string[],
) => Promise<Readonly<Record<string, number>>>

/** The address a result's pick opens before the JavaScript: the film on
 * the card, with the search kept. */
const pickIn = (search: SearchAnswer | null) => (id: string) => {
  const params = new URLSearchParams({ filme: id })
  if (search) params.set('buscar', search.query)
  return `${RATINGS_PATH}?${params.toString()}`
}

/** Her Notas of the films found, asked once per film as they come up. */
function useRated(
  loadRatings: LoadRatings | undefined,
  given: Readonly<Record<string, number>>,
  ids: readonly string[],
) {
  const [rated, setRated] = useState<Record<string, number>>({})
  const [asked] = useState(() => new Set(Object.keys(given)))
  const shown = ids.join(' ')
  useEffect(() => {
    if (!loadRatings) return
    const fresh = shown.split(' ').filter((id) => id !== '' && !asked.has(id))
    if (fresh.length === 0) return
    for (const id of fresh) asked.add(id)
    loadRatings(fresh).then(
      (found) => setRated((all) => ({ ...all, ...found })),
      () => undefined,
    )
  }, [loadRatings, shown, asked])
  return { ...given, ...rated }
}

function RatingSearch({
  initial,
  rated: given,
  pending,
  onRate,
  loadRatings,
}: {
  /** What the page's `?buscar=` found. */
  initial: SearchAnswer | null
  /** Her Notas of the films the page found already. */
  rated: Readonly<Record<string, number>>
  /** The Notas of the draft, by film. */
  pending: Readonly<Record<string, number>>
  /** A tap on the scale of a film found. */
  onRate: (film: SearchedFilm, rating: number) => void
  loadRatings?: LoadRatings
}) {
  const live = useHydrated()
  if (!live)
    return (
      <CatalogSearch
        action={RATINGS_PATH}
        scope="films"
        answer={initial}
        pick={pickIn(initial)}
        pickAs={{
          text: RATINGS.pick,
          label: RATINGS.pickLabel,
          card: {
            directedBy: RATINGS.directedBy,
            rated: (id) => given[id],
            ratedText: RATINGS.yourRating,
            change: { text: RATINGS.change, label: RATINGS.changeLabel },
          },
        }}
        lead={RATINGS.searchLead}
      />
    )
  return (
    <LiveSearch
      initial={initial}
      given={given}
      pending={pending}
      onRate={onRate}
      loadRatings={loadRatings}
    />
  )
}

type LiveSearchProps = {
  initial: SearchAnswer | null
  given: Readonly<Record<string, number>>
  pending: Readonly<Record<string, number>>
  onRate: (film: SearchedFilm, rating: number) => void
  loadRatings?: LoadRatings
}

function LiveSearch({
  initial,
  given,
  pending,
  onRate,
  loadRatings,
}: LiveSearchProps) {
  const [shown, setShown] = useState(() => shownFilms(initial))
  const rated = useRated(loadRatings, given, shown)
  const [picked, setPicked] = useState<FilmMatch | null>(null)
  const field = useRef<HTMLInputElement>(null)
  return (
    <section
      aria-labelledby="buscar-notas"
      className="flex flex-col gap-md"
      id="buscar-catalogo"
    >
      <h2 id="buscar-notas" className="font-display text-step-title-small">
        {CATALOG_SEARCH.title}
      </h2>
      <CatalogCombobox
        label={RATINGS.searchLabel}
        hint={RATINGS.searchLead}
        name="buscar"
        initial={initial}
        inputRef={field}
        // The field keeps the text: the list opens again on it, each film
        // with the Nota just given (#924).
        keep
        search={searchFilms}
        optionsOf={(answer) =>
          filmOptions(answer).map((option) => ({
            ...option,
            aside: ratingText(pending[option.key], rated[option.key]),
          }))
        }
        onAnswer={(answer) => setShown(shownFilms(answer))}
        onPick={setPicked}
      />
      {picked && (
        <PickedFilm
          film={picked}
          rated={rated[picked.id]}
          pending={pending[picked.id]}
          onRate={(rating) => {
            onRate(searchedFilm(picked), rating)
            setPicked(null)
            requestAnimationFrame(() => field.current?.focus())
          }}
        />
      )}
    </section>
  )
}

function searchedFilm(film: FilmMatch): SearchedFilm {
  return { id: film.id, title: foundTitle(film).title, year: film.year }
}

function shownFilms(answer: SearchAnswer | null | undefined) {
  return answer && 'found' in answer ? answer.found.films.map((f) => f.id) : []
}

/** Her Nota of a film found: in the draft, or written; none. */
const ratingText = (pending: number | undefined, rated: number | undefined) =>
  pending !== undefined
    ? RATINGS.pendingRating(pending)
    : rated === undefined
      ? undefined
      : RATINGS.yourRating(rated)

/** The film she picked: its row and the 1–10 scale under it. */
function PickedFilm({
  film,
  rated,
  pending,
  onRate,
}: {
  film: FilmMatch
  rated: number | undefined
  pending: number | undefined
  onRate: (rating: number) => void
}) {
  const { title } = foundTitle(film)
  const label = film.year === null ? title : `${title} (${film.year})`
  const covers = useSearchCovers([film.id])
  return (
    <div className="flex flex-col gap-sm rounded-card border border-rule bg-surface p-lg">
      <div className="flex items-center gap-md">
        {pending !== undefined && <RatingDisc>{pending}</RatingDisc>}
        <SearchResultRow
          item={filmItem(film)}
          poster={covers[film.id] ?? null}
          aside={ratingText(pending, rated)}
        />
      </div>
      <RatingScale
        label={RATINGS.scaleOf(label)}
        value={pending ?? rated ?? null}
        onRate={onRate}
      />
    </div>
  )
}

// The rating screen (#144; #274 made it say what each tap did; #923 made it keep her place): the Catálogo search
// right under the title, which searches as she types and gives each film found its 1–10 scale in place, with no
// reload; the film picked before the JavaScript (or by "Mudar" on Meu gosto) on its card; and a bar stuck above the
// tabs with the Notas of this sitting, how many she has toward `[rating_percentile] min_ratings` (the one goal every
// screen says), and Pronto. The draft is the one the Galeria's rating mode keeps too (`rating-draft.ts`). The Fila de
// Notas is that rating mode (#571): the screen links to it under the search.

/** The Nota a digit key gives on the rating card: 1 to 9, and 0 for 10. */
const digitRating = (key: string) =>
  /^[0-9]$/.test(key) ? Number(key) || 10 : null

/** How the screen asks for a film's card (poster, synopsis, directors):
 * the route's server function; none in the tests and the stories that
 * leave the server alone. */
type LoadCard = (film: string) => Promise<FilmCard | null>

/** The film on the card: the year and the genres (from the Fila) in chips,
 * the directors and the runtime under the title. */
type CardFilm = {
  id: string
  title: string
  /** The original title when it differs from `title` (#470). */
  originalTitle?: string | null
  year: number | null
  genres: readonly string[]
  directors: readonly string[]
  runtime: number | null
}

const yearText = (year: number | null) => (year === null ? null : `${year}`)

const taken = (draft: Draft, id: string) =>
  id in draft.ratings || draft.skipped.includes(id)

/** The film to rate: the one picked in the search, until it has a Nota. */
function filmsLeft(
  draft: Draft,
  search: SearchAnswer | null,
  film: string | undefined,
  card: FilmCard | null | undefined,
): CardFilm[] {
  const found =
    film !== undefined && search && 'found' in search
      ? search.found.films.find((f) => f.id === film)
      : undefined
  // A film no search found ("Mudar" on Meu gosto, #274): its card.
  const picked =
    film === undefined || taken(draft, film)
      ? undefined
      : found
        ? {
            ...found,
            title: foundTitle(found).title,
            originalTitle: foundTitle(found).original,
            genres: [],
            runtime: null,
          }
        : card?.id === film
          ? {
              id: card.id,
              title: card.title,
              originalTitle: card.originalTitle,
              year: card.year,
              genres: [],
              directors: card.directors,
              runtime: card.runtime,
            }
          : undefined
  return picked ? [picked] : []
}

/** The rating screen (`RATINGS_PATH`). The Notas wait in the browser's
 * draft until Pronto posts them to `/notas/enviar`, which writes them in
 * one commit and comes back saying how many (`written`); with the
 * JavaScript, by `fetch`, without a reload (#240). `queue` is null when
 * the engine cannot run on this server. */
export function RatingScreen({
  queue,
  search,
  film,
  picked,
  rated = {},
  written,
  refusal,
  loadCard,
  loadRatings,
}: {
  queue: RatingQueue | null
  search: SearchAnswer | null
  film?: string
  /** The card of `film`, when no search holds it. */
  picked?: FilmCard | null
  /** Her Nota of the films on screen that have one, 1 to 10. */
  rated?: Readonly<Record<string, number>>
  written?: number
  refusal?: RatingRefusal
  loadCard?: LoadCard
  /** Her Notas of the films the live search finds. */
  loadRatings?: LoadRatings
}) {
  const { feedback, onAnswer } = usePostedFeedback()
  return (
    <Screen
      title={RATINGS.title}
      lead={RATINGS.lead}
      back={{ href: MY_TASTE, label: RATINGS.back }}
    >
      {refusal && (
        <div ref={feedback}>
          <Alert>{RATINGS.refusals[refusal]}</Alert>
        </div>
      )}
      {queue === null ? (
        <Alert>{RATINGS.unavailable}</Alert>
      ) : (
        <Rating
          queue={queue}
          search={search}
          film={film}
          picked={picked}
          rated={rated}
          written={written}
          settled={written !== undefined ? 'written' : refusal && 'refused'}
          onAnswer={onAnswer}
          feedback={refusal ? undefined : feedback}
          loadCard={loadCard}
          loadRatings={loadRatings}
        />
      )}
    </Screen>
  )
}

/** The draft as the page holds it. What the server's page had: none. In
 * the browser, the stored one, settled by Pronto's answer, until the Dono
 * changes it; each change is stored at once. */
function useDraft(person: string, settled?: 'written' | 'refused') {
  const stored = useSyncExternalStore(
    subscribeDraft,
    () => storedDraft(person),
    () => null,
  )
  const [edited, setEdited] = useState<Draft | null>(null)
  const kept = parseDraft(stored)
  const draft = edited ?? (settled ? settle(kept, settled === 'written') : kept)
  useEffect(() => {
    if (settled)
      saveDraft(person, settle(loadDraft(person), settled === 'written'))
  }, [person, settled])
  const change = (next: Draft) => {
    saveDraft(person, next)
    setEdited(next)
  }
  return [draft, change] as const
}

/** The cards the screen asked for, by film; each asked once. */
function useCards(loadCard: LoadCard | undefined, ids: readonly string[]) {
  const [cards, setCards] = useState<Record<string, FilmCard | null>>({})
  const asked = useRef(new Set<string>())
  const wanted = ids.join(' ')
  useEffect(() => {
    if (!loadCard) return
    for (const id of wanted.split(' ')) {
      if (id === '' || asked.current.has(id)) continue
      asked.current.add(id)
      loadCard(id).then(
        (card) => setCards((all) => ({ ...all, [id]: card })),
        () => setCards((all) => ({ ...all, [id]: null })),
      )
    }
  }, [loadCard, wanted])
  return cards
}

/** Pronto's answer, in the address it comes back to: written (`feito`)
 * or refused (`erro`), heard by `settled`; anything else, nothing. */
function settleAnswer(to: string, settled: (written: boolean) => void) {
  const answer = new URL(to, window.location.origin).searchParams
  if (answer.has('feito') || answer.has('erro')) settled(answer.has('feito'))
}

/** What a tap on the card does to the draft, and what it says aloud
 * (`say`, null for nothing, which also takes the focus back to the card's
 * title). `name` is the film's on the card. */
function taps({
  draft,
  change,
  queue,
  current,
  say,
  name,
}: {
  draft: Draft
  change: (next: Draft) => void
  queue: RatingQueue
  current: CardFilm | undefined
  say: (text: string | null, focus?: boolean) => void
  name: string
}) {
  return {
    rate: (rating: number) => {
      if (!current) return
      change(withRating(draft, current, rating))
      say(RATINGS.announceRated(rating, name))
    },
    /** A film of the live search: its row stays where it was (#923). */
    rateFound: (
      film: { id: string; title: string; year: number | null },
      rating: number,
    ) => {
      change(withRating(draft, film, rating))
      say(RATINGS.announceRated(rating, film.title), false)
    },
    undo: () => {
      const back = lastTaken(draft)
      change(undoLast(draft))
      const backTitle =
        (back && draft.ratings[back]?.title) ??
        queue.films.find((f) => f.id === back)?.title
      say(backTitle ? RATINGS.announceUndone(backTitle) : null)
    },
  }
}

/** Pronto's answer, heard without a reload: written, the sent Notas leave
 * the draft; refused, they stay. */
type OnAnswer = (to: string, form: HTMLFormElement) => Answered

type RatingProps = {
  queue: RatingQueue
  search: SearchAnswer | null
  film?: string
  picked?: FilmCard | null
  rated: Readonly<Record<string, number>>
  written?: number
  settled?: 'written' | 'refused'
  onAnswer: OnAnswer
  feedback?: RefObject<HTMLDivElement | null>
  loadCard?: LoadCard
  loadRatings?: LoadRatings
}

function Rating(props: RatingProps) {
  const { queue, search, picked, rated, written, feedback, loadRatings } = props
  const { voice, sitting, current, cards, count, actions } = useRating(props)
  const { draft, change } = sitting
  return (
    <>
      <Announced text={voice.announced} />
      <Stage
        queue={queue}
        written={written}
        feedback={feedback}
        sitting={sitting}
        voice={voice}
        actions={actions}
        film={current}
        card={
          current &&
          (cards[current.id] ??
            (current.id === picked?.id ? picked : undefined))
        }
        rated={current && rated[current.id]}
      />
      <RatingSearch
        initial={search}
        rated={rated}
        pending={pendingOf(draft)}
        onRate={actions.rateFound}
        loadRatings={loadRatings}
      />
      <DraftList
        draft={draft}
        onRemove={(id) => change(withoutRating(draft, id))}
      />
      {!current && <RatingModeLink />}
      {/* After Pronto, with nothing left to send, the bar goes: its
          button would be a second orange one next to "Pedir filme"
          (#274). */}
      {!(written !== undefined && !sitting.more && rated0(draft)) && (
        <RatingBar
          draft={draft}
          count={count}
          goal={queue.needed}
          onSend={() => saveDraft(queue.person, sending(draft))}
          onAnswer={sitting.sent}
        />
      )}
    </>
  )
}

function useRating({
  queue,
  search,
  film,
  picked,

  settled,
  onAnswer,

  loadCard,
}: RatingProps) {
  const voice = useVoice()
  const sitting = useSitting(queue, settled, onAnswer, voice.clear)
  const { draft, change } = sitting
  const left = filmsLeft(draft, search, film, picked)
  const [current] = left
  const cards = useCards(
    loadCard,
    left.map((f) => f.id),
  )
  const count = queue.rated + Object.keys(draft.ratings).length
  const nameOf = (f?: CardFilm) => f && (cards[f.id]?.title ?? f.title)
  const actions = taps({
    draft,
    change,
    queue,
    current,
    say: voice.say,
    name: nameOf(current) ?? '',
  })
  return { voice, sitting, current, cards, count, actions }
}

/** The draft's Notas, by film. */
const pendingOf = (draft: Draft) =>
  Object.fromEntries(
    Object.entries(draft.ratings).map(([id, entry]) => [id, entry.rating]),
  )

/** No Nota waits in the draft. */
const rated0 = (draft: Draft) => Object.keys(draft.ratings).length === 0

/** What each tap did, aloud (`aria-live`, not a status: the page's status
 * is what the last post did). */
function Announced({ text }: { text: string }) {
  return (
    <p aria-live="polite" className="sr-only">
      {text}
    </p>
  )
}

/** What the screen holds above the draft: after Pronto, how many went in;
 * with the goal reached, the ten; else the last tap and the film to rate. */
function Stage({
  queue,
  written,
  feedback,
  sitting,
  voice,
  actions,
  film,
  card,
  rated,
}: {
  queue: RatingQueue
  written?: number
  feedback?: RefObject<HTMLDivElement | null>
  sitting: ReturnType<typeof useSitting>
  voice: ReturnType<typeof useVoice>
  actions: ReturnType<typeof taps>
  film: CardFilm | undefined
  card: FilmCard | null | undefined
  /** Her Nota of the film on the card, if she gave one. */
  rated: number | undefined
}) {
  const { draft, reached, setReached, more, setMore } = sitting
  const inDraft = Object.keys(draft.ratings).length
  const count = queue.rated + inDraft
  if (written !== undefined && !more)
    return (
      <WrittenBlock
        written={written}
        count={queue.rated}
        goal={queue.needed}
        feedback={feedback}
        onMore={() => {
          setMore(true)
          voice.say(null)
        }}
      />
    )
  // The goal reached in this sitting: said once, then the card again.
  if (queue.rated < queue.needed && count >= queue.needed && !reached)
    return <GoalBlock goal={queue.needed} onMore={() => setReached(true)} />
  return (
    <>
      <LastTaken draft={draft} queue={queue} onUndo={actions.undo} />
      {film && (
        <FilmCardView
          film={film}
          card={card}
          rated={rated}
          pending={draft.ratings[film.id]?.rating}
          titleRef={voice.title}
          onRate={actions.rate}
        />
      )}
    </>
  )
}

/** The sitting: the draft, the goal, whether the Dono asked for more after
 * Pronto (`more`), and Pronto's answer (`sent`), which settles the draft. */
function useSitting(
  queue: RatingQueue,
  settled: 'written' | 'refused' | undefined,
  onAnswer: OnAnswer,
  /** Pronto's answer clears what the last tap said (#923). */
  hush: () => void,
) {
  const [draft, change] = useDraft(queue.person, settled)
  const [reached, setReached] = useState(false)
  const [more, setMore] = useState(false)
  const sent: OnAnswer = (to, form) => {
    settleAnswer(to, (written) =>
      change(settle(loadDraft(queue.person), written)),
    )
    setMore(false)
    hush()
    return onAnswer(to, form)
  }
  return { draft, change, reached, setReached, more, setMore, sent }
}

/** What the screen says aloud, and the card's title the focus goes back
 * to: `say` takes the words (null for none) and moves the focus, unless
 * `focus` is false (a row of the search keeps it); `clear` empties it. */
function useVoice() {
  const [announced, setAnnounced] = useState('')
  const title = useRef<HTMLHeadingElement>(null)
  const say = (text: string | null, focus = true) => {
    if (text !== null) setAnnounced(text)
    if (focus) requestAnimationFrame(() => title.current?.focus())
  }
  const clear = () => setAnnounced('')
  return { announced, title, say, clear }
}

/** Where the Fila's card was (#571): the Galeria of the films she has not
 * seen, to rate many at once. */
function RatingModeLink() {
  const { ratingMode } = RATINGS
  return (
    <section className="flex flex-col items-start gap-md rounded-card border border-rule bg-surface p-xl">
      <h2 className="font-display text-step-title-small">{ratingMode.title}</h2>
      <p className="text-evidence text-pretty text-ink-2">{ratingMode.text}</p>
      <AppLink
        href={RATING_MODE_PATH}
        className={buttonClass({ variant: 'secondary' })}
      >
        {ratingMode.link}
      </AppLink>
    </section>
  )
}

/** After Pronto: how many went in, in the hand note the next step, and
 * the two ways on. */
function WrittenBlock({
  written,
  count,
  goal,
  feedback,
  onMore,
}: {
  written: number
  count: number
  goal: number
  /** Where the page's posted feedback lands. */
  feedback?: RefObject<HTMLDivElement | null>
  onMore: () => void
}) {
  return (
    <div ref={feedback}>
      <WrittenNote
        written={written}
        count={count}
        goal={goal}
        onMore={onMore}
      />
    </div>
  )
}

function WrittenNote({
  written,
  count,
  goal,
  onMore,
}: {
  written: number
  count: number
  goal: number
  onMore: () => void
}) {
  return (
    <section className="flex flex-col gap-lg rounded-card border border-rule bg-surface p-xl">
      <PlainNotice>{RATINGS.written(written)}</PlainNotice>
      {count >= goal && (
        <p className="font-hand text-hand-large leading-tight text-ink">
          {RATINGS.writtenNext}
        </p>
      )}
      <div className="flex flex-wrap gap-sm">
        <AppLink href="/sessoes/nova" className={buttonClass()}>
          {RATINGS.ask}
        </AppLink>
        <Button variant="secondary" onClick={onMore}>
          {RATINGS.moreRatings}
        </Button>
      </div>
    </section>
  )
}

/** The goal reached in this sitting: said once, then the card again. */
function GoalBlock({ goal, onMore }: { goal: number; onMore: () => void }) {
  return (
    <section className="flex flex-col gap-lg rounded-card border border-rule bg-surface p-xl">
      <p className="font-hand text-hand-large leading-tight text-ink">
        {RATINGS.goal(goal)}
      </p>
      <p className="text-ink-2">{RATINGS.goalLead}</p>
      <Button variant="secondary" className="self-start" onClick={onMore}>
        {RATINGS.more}
      </Button>
    </section>
  )
}

/** The last tap, on its disc as it sticks on, with "Voltar ao anterior". */
function LastTaken({
  draft,
  queue,
  onUndo,
}: {
  draft: Draft
  queue: RatingQueue
  onUndo: () => void
}) {
  const id = lastTaken(draft)
  if (id === undefined) return null
  const entry = draft.ratings[id]
  const title =
    entry?.title ?? queue.films.find((f) => f.id === id)?.title ?? id
  return (
    <div className="-mb-lg flex min-h-touch items-center gap-md">
      {entry ? (
        <span key={draft.history.length} className="motion-safe:animate-stick">
          <RatingDisc>{entry.rating}</RatingDisc>
        </span>
      ) : null}
      <span className="min-w-0 flex-1 truncate text-meta text-ink-2">
        {entry ? RATINGS.lastRated(title) : RATINGS.lastSkipped(title)}
      </span>
      <Button
        variant="quiet"
        aria-label={RATINGS.undoLabel(title)}
        onClick={onUndo}
      >
        {RATINGS.undo}
      </Button>
    </div>
  )
}

/** The Notas not yet written, each on its orange disc with "Tirar"; only
 * when there is one. */
function DraftList({
  draft,
  onRemove,
}: {
  draft: Draft
  onRemove: (id: string) => void
}) {
  const rated = Object.entries(draft.ratings)
  if (rated.length === 0) return null
  return (
    <section aria-labelledby="minhas-notas" className="flex flex-col gap-xs">
      <h2
        id="minhas-notas"
        className="font-display text-label text-ink-2 uppercase"
      >
        {RATINGS.draft}
      </h2>
      <ul className="flex flex-col">
        {rated.map(([id, entry]) => (
          <li
            key={id}
            className="flex items-center gap-lg border-rule py-sm not-first:border-t"
          >
            <RatingDisc>{entry.rating}</RatingDisc>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="font-display text-row-title">{entry.title}</span>
              <Meta
                parts={[yearText(entry.year), RATINGS.rate(entry.rating)]}
              />
            </span>
            <Button
              variant="quiet"
              aria-label={RATINGS.remove(entry.title)}
              onClick={() => onRemove(id)}
            >
              {RATINGS.removeLabel}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  )
}

type RatingBarProps = {
  draft: Draft
  count: number
  goal: number
  onSend: () => void
  onAnswer: OnAnswer
}

/** The bar stuck to the bottom in place of the tabs (the one action bar, #943): the last Notas
 * of the draft on small discs, how many she has toward the goal, and
 * Pronto, the screen's one orange button, which posts the draft (by
 * `fetch` once the JavaScript is in). With nothing to send, Pronto is a
 * plain option, not the orange (#274), and says so instead of posting. */
function RatingBar({ draft, count, goal, onSend, onAnswer }: RatingBarProps) {
  const rated = Object.entries(draft.ratings)
  const { onSubmit, busy, failed } = useMutationSubmit(onAnswer)
  const [empty, setEmpty] = useState(false)
  return (
    <section
      data-action-bar=""
      aria-label={RATINGS.bar}
      className="sticky bottom-0 z-10 flex flex-col gap-2xs rounded-t-panel border-x border-t border-rule bg-surface px-lg pt-sm pb-bar-safe"
    >
      <MutationForm
        submit={rateSubmit}
        values={Object.fromEntries(
          rated.map(([id, entry]) => [ratingField(id), entry.rating]),
        )}

        action="/notas/enviar"
        className="flex items-center justify-between gap-md"
        onSubmit={(event) => {
          if (rated.length === 0) {
            event.preventDefault()
            setEmpty(true)
            return
          }
          setEmpty(false)
          onSend()
          onSubmit(event)
        }}
      >
        <Progress draft={draft} count={count} goal={goal} />
        <button
          type="submit"
          aria-label={
            busy === null ? RATINGS.doneLabel(rated.length) : undefined
          }
          className={buttonClass({
            variant: rated.length > 0 ? 'primary' : 'secondary',
            className: 'shrink-0',
          })}
          disabled={busy !== null}
        >
          {busy === null ? RATINGS.done(rated.length) : RATINGS.writing}
        </button>
      </MutationForm>
      {empty && rated.length === 0 && (
        <p className="text-meta text-ink">{RATINGS.nothing}</p>
      )}
      <PostFailed failed={failed} />
    </section>
  )
}

/** Circles the bar shows, "+N" among them when the draft has more: three
 * keep "7 de 10 Notas" and "Pronto · 7" on one line at 390px (#274). */
const BAR_DISCS = 3

/** The last Notas of the draft on small discs (three, or two and "+N"), and how
 * many she has: toward the ten, or just how many once she has them. */
function Progress({
  draft,
  count,
  goal,
}: {
  draft: Draft
  count: number
  goal: number
}) {
  const all = draft.history.filter((id) => id in draft.ratings)
  const recent = all
    .slice(all.length > BAR_DISCS ? 1 - BAR_DISCS : -BAR_DISCS)
    .map((id) => [id, draft.ratings[id]?.rating ?? 0] as const)
  const hidden = all.length - recent.length
  return (
    <div className="flex min-w-0 items-center gap-sm">
      {recent.length > 0 && (
        <span aria-hidden="true" className="flex shrink-0 -space-x-2">
          {recent.map(([id, rating]) => (
            <SmallDisc key={id}>{rating}</SmallDisc>
          ))}
          {hidden > 0 && <SmallDisc muted>{`+${hidden}`}</SmallDisc>}
        </span>
      )}
      <span
        aria-label={RATINGS.progressLabel(count, goal)}
        className="font-display text-row-title whitespace-nowrap tabular-nums"
      >
        {RATINGS.progress(count, goal)}
      </span>
    </div>
  )
}

/** A Nota of the draft in the bar: the orange disc, small; `muted`, the
 * count of the ones it leaves out. */
function SmallDisc({
  children,
  muted = false,
}: {
  children: ReactNode
  muted?: boolean
}) {
  return (
    <span
      className={`inline-grid size-7 place-items-center rounded-round border-2 border-surface font-display text-meta-strong tabular-nums ${muted ? 'bg-surface-2 text-ink' : 'bg-sticker-orange text-on-sticker'}`}
    >
      {children}
    </span>
  )
}

/** The film to rate: on its tape (the poster, or the title on the cover),
 * the Portuguese title with the original under it, the directors, the
 * year and the runtime, the synopsis in two lines, the genres; then the
 * one scale of 1 to 10 (`RatingScale`, #923). A tap on a number is the
 * Nota; with the focus on the card, so is a digit key (0 for 10). No "Não
 * vi": she picked the film herself (#923). */
function FilmCardView({
  film,
  card,
  rated,
  pending,
  titleRef,
  onRate,
}: {
  film: CardFilm
  card?: FilmCard | null
  /** Her Nota of the film, if she gave one: a tap changes it. */
  rated?: number
  /** Her Nota of the film in the draft, not written yet. */
  pending?: number
  titleRef: RefObject<HTMLHeadingElement | null>
  onRate: (rating: number) => void
}) {
  const shown = card?.title ?? film.title
  return (
    <article
      aria-label={RATINGS.queueLabel}
      onKeyDown={(event) => {
        const rating = digitRating(event.key)
        if (rating === null || event.altKey || event.ctrlKey || event.metaKey)
          return
        event.preventDefault()
        onRate(rating)
      }}
      className="flex flex-col gap-xl rounded-card border border-rule bg-surface p-xl pt-2xl"
    >
      <div className="flex gap-xl">
        <TapeCase
          className="w-[96px] sm:w-[120px]"
          cover={
            <PosterCover
              src={card?.poster ?? null}
              title={shown}
              alt={RATINGS.poster(shown)}
              sizes="(min-width: 640px) 120px, 96px"
              load="priority"
            />
          }
        />
        <CardDetails film={film} card={card} titleRef={titleRef} />
      </div>
      <div className="border-t border-rule pt-xl">
        <RatingScale
          value={pending ?? rated ?? null}
          hint={rated === undefined ? undefined : RATINGS.ratedNow(rated)}
          onRate={onRate}
        />
      </div>
    </article>
  )
}

/** The film's titles, directors, year, runtime, synopsis and genres. */
function CardDetails({
  film,
  card,
  titleRef,
}: {
  film: CardFilm
  card?: FilmCard | null
  titleRef: RefObject<HTMLHeadingElement | null>
}) {
  const shown = card?.title ?? film.title
  const original = card ? card.originalTitle : film.originalTitle
  const directors = card?.directors ?? film.directors
  const runtime = card?.runtime ?? film.runtime
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-sm">
      <div className="flex flex-col gap-2xs">
        <FilmTitle
          as="h2"
          titleRef={titleRef}
          tabIndex={-1}
          title={shown}
          original={original}
          titleClassName="font-display text-title outline-none"
        />
      </div>
      <Meta
        parts={[
          directors.length > 0 ? RATINGS.directedBy(directors) : null,
          yearText(film.year),
          runtime === null ? null : RATINGS.runtime(runtime),
        ]}
      />
      {card?.synopsis && (
        <p className="line-clamp-2 text-meta text-ink-2">{card.synopsis}</p>
      )}
      {film.genres.length > 0 && (
        <div className="flex flex-wrap gap-xs">
          {film.genres.map((genre) => (
            <Chip key={genre}>{genre}</Chip>
          ))}
        </div>
      )}
    </div>
  )
}

/** Where the way back goes when the app does not know the way in: the
 * page of the Pessoa she rates for (#1102), else Explorar. A filter
 * reloads the page with the same `pessoa=`, so the way back never falls
 * to Explorar under her. */
const ratingBack = (view: { person: string; name: string; self: boolean }) =>
  view.self
    ? BACK_TO_EXPLORE
    : { href: `/pessoas/${view.person}`, label: view.name }

// The Galeria's rating mode (#569, map #452): the films a Pessoa has not seen, most voted first, with the Galeria's
// filters. A tap on a poster opens the 1–10 strip at the foot of the screen; a Nota (seen is said with one, #1542)
// goes to the draft, which "Pronto" writes in one commit. "Não vi" is no Fact: the film leaves the grid for that
// Pessoa in this browser only (localStorage, so the page works without it). When the Dono rates for herself, her
// Notas wait in the one draft Dar notas keeps too (#923): a Nota given there is pending here, and this Pronto writes
// it. Anything in the draft, hers in the shared one too, asks before she leaves (#968): the browser's own question
// here, the route's for its links; the count of her Notas says apart the ones not written yet. The grid grows as it
// scrolls, as the Galeria's (#894). Redrawn on the design system in #992: the way back to Explorar above the title
// (the foot hides the tabs on the phone), whose Notas and how many, then the grid of posters. Without the script,
// each cover is a link to the film page's Nota scale, or, for another Pessoa, opens a form that writes hers (#1280).
// Dar notas is this page (#1508): Explorar in rating mode, with its title search, shelves, quick filters and order,
// every link to this page. Its own shelf, Sagas, opens the Sagas picker (`sagas`, the SagaPicker) in place of the
// grid; any other filter or shelf goes back to the grid.

type Film = GalleryView['films'][number]

/** The grid's columns, as its classes lay them out (the Galeria's). */
const RATING_COLUMNS = [
  { from: 0, count: 3 },
  { from: 560, count: 4 },
  { from: 1040, count: 5 },
]

/** A row of posters before it is measured. */
const RATING_ROW = 240

const hiddenKey = (person: string) => `filmes-galeria-nao-vi:${person}`

function parseHidden(text: string): string[] {
  try {
    const value: unknown = JSON.parse(text)
    return Array.isArray(value)
      ? value.filter((id): id is string => typeof id === 'string')
      : []
  } catch {
    return []
  }
}

/** Whoever reads the hidden films hears of a "Não vi". */
const listeners = new Set<() => void>()
const subscribe = (changed: () => void) => {
  listeners.add(changed)
  return () => {
    listeners.delete(changed)
  }
}

/** The films "Não vi" took out for `person`: none before the page is on,
 * nor without storage. */
function useHidden(person: string) {
  const text = useSyncExternalStore(
    subscribe,
    () => openStorage()?.getItem(hiddenKey(person)) ?? '[]',
    () => '[]',
  )
  const hide = (film: string) => {
    const next = [...parseHidden(text).filter((id) => id !== film), film]
    openStorage()?.setItem(hiddenKey(person), JSON.stringify(next))
    for (const changed of listeners) changed()
  }
  return [new Set(parseHidden(text)), hide] as const
}

/** What a cover shows: the poster, her mark on it, title and year. */
function PosterFace({
  film,
  mark,
  open,
}: {
  film: Film
  mark?: number | 'seen'
  open: boolean
}) {
  return (
    <>
      <span className="relative block">
        <PosterImage
          fraction={film.progress}
          src={film.poster}
          title={film.title}
          sizes={GALLERY_SIZES}
          className={cx(
            'transition-transform duration-(--duration-state) ease-(--ease-house) group-active:scale-[0.98]',
            open && 'outline-2 outline-offset-2 outline-brand-ink',
          )}
        />
        {mark !== undefined && (
          <SeenSeal mark={mark}>{GALLERY_RATING.marked(mark)}</SeenSeal>
        )}
      </span>
      <span className="mt-2 line-clamp-2 text-title-s font-stretch-semi-condensed">
        {film.title}
      </span>
      <span className="mt-0.5 text-caption text-fg-2 tabular-nums">
        {film.year}
      </span>
    </>
  )
}

const POSTER_TAP =
  'group flex cursor-pointer flex-col rounded-md text-left font-ui text-fg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-ink'

const NOTA_OPTIONS = [
  { value: '', label: GALLERY_RATING.plain.choose },
  ...Array.from({ length: 10 }, (_, i) => ({
    value: String(i + 1),
    label: String(i + 1),
  })),
]

/** Without the script, for another Pessoa (#1280): the cover opens her own
 * small form, posting to Pronto's address with her `pessoa`, a Nota (seen
 * is said with one, #1542). The film page's scale would write the
 * Dono's. */
function PlainRate({
  film,
  action,
  name,
}: {
  film: Film
  action: string
  name: string
}) {
  return (
    <details className="group/plain flex min-w-0 flex-col">
      <summary
        aria-label={name}
        className={cx(
          POSTER_TAP,
          'list-none [&::-webkit-details-marker]:hidden',
        )}
      >
        <PosterFace film={film} open={false} />
      </summary>
      <GalleryRatingMutationForm
        submit={rateModeSubmit}
        action={action}
        className="mt-2 flex flex-col gap-2"
      >
        <Select
          name={ratingField(film.id)}
          label={GALLERY_RATING.strip(film.title)}
          options={NOTA_OPTIONS}
          required
        />
        <button
          type="submit"
          className={buttonClass({ variant: 'secondary', className: 'px-2' })}
        >
          {GALLERY_RATING.plain.save}
        </button>
      </GalleryRatingMutationForm>
    </details>
  )
}

/** A cover: a tap opens the strip. Until the script runs (and without
 * it) the strip cannot open: for herself, the cover is a link to the film
 * page's Nota scale; for another Pessoa (`rateFor`, Pronto's address), it
 * opens her own forms (#1280). */
function Poster({
  film,
  mark,
  open,
  onOpen,
  rateFor,
}: {
  film: Film
  mark?: number | 'seen'
  open: boolean
  onOpen: () => void
  rateFor: string | null
}) {
  const live = useRouterHydrated()
  const name = GALLERY.poster(film.title, film.year ?? null)
  if (!live && rateFor !== null)
    return <PlainRate film={film} action={rateFor} name={name} />
  const face = <PosterFace film={film} mark={mark} open={open} />
  return (
    <div className="flex min-w-0 flex-col">
      {live ? (
        <button
          type="button"
          aria-expanded={open}
          aria-label={
            mark === undefined
              ? name
              : `${name}, ${GALLERY_RATING.marked(mark)}`
          }
          onClick={onOpen}
          className={POSTER_TAP}
        >
          {face}
        </button>
      ) : (
        <AppLink
          href={filmRatingPath(film.id)}
          aria-label={name}
          className={POSTER_TAP}
        >
          {face}
        </AppLink>
      )}
    </div>
  )
}

/** The screen's column, on the design system's canvas. */
function Column({ children }: { children: ReactNode }) {
  return (
    <div className="bg-canvas font-ui text-fg">
      <main className="mx-auto flex w-full max-w-page flex-col gap-3 px-4 pt-2 pb-10 min-[560px]:gap-4 min-[900px]:max-w-wide min-[900px]:pt-6">
        {children}
      </main>
    </div>
  )
}

function Plain({ title, hint }: { title: string; hint?: string }) {
  const back = useBack(BACK_TO_EXPLORE)
  return (
    <Column>
      <PageHeader title={GALLERY_RATING.title} back={back} />
      <EmptyState icon="alert" title={title}>
        {hint}
      </EmptyState>
    </Column>
  )
}

/** What the last Pronto came back with. */
function Answer({ search }: { search: RatingModeSearch }) {
  const text =
    search.erro !== undefined
      ? GALLERY_RATING.refusals[search.erro]
      : search.feito !== undefined
        ? GALLERY_RATING.written(search.feito, search.vistos)
        : null
  if (text === null) return null
  return (
    <Notice tone={search.erro !== undefined ? 'alert' : 'ok'}>{text}</Notice>
  )
}

type Page = Extract<RatingModeView, { kind: 'page' }>

/** Her Notas in the shared draft, by film; none when the Dono rates for
 * someone else, or before the page is on. */
function useSharedRatings(person: string, shared: boolean) {
  const stored = useSyncExternalStore(
    subscribeDraft,
    () => (shared ? storedDraft(person) : null),
    () => null,
  )
  const ratings: Record<string, number> = {}
  for (const [id, entry] of Object.entries(parseDraft(stored).ratings))
    ratings[id] = entry.rating
  return ratings
}

/** The draft and the strip: which film is open, and what each holds. Her
 * own Notas go to the shared draft (`shared`); the rest stays here. Pronto's
 * answer (`settled`) takes the written Notas out of the shared draft. */
function useGalleryRatingDraft(
  person: string,
  shared: boolean,
  settled: 'written' | 'refused' | undefined,
  pessoa: string | undefined,
) {
  // Leaving Dar notas, or for another Pessoa's, with a draft asks first
  // (#968); a filter stays on this page and keeps the draft (#1977).
  const onUnsaved = useLeaveQuestion(
    GALLERY_RATING.leave,
    (next) => String(next.avaliar) !== '1' || next.pessoa !== pessoa,
  )
  const ratings = useSharedRatings(person, shared)
  const [local, setLocal] = useState<PendingDraft>({})
  const [open, setOpen] = useState<Film | null>(null)
  const sent = useRef(false)
  useEffect(() => {
    if (shared && settled)
      saveDraft(person, settle(loadDraft(person), settled === 'written'))
  }, [person, shared, settled])
  const mark = (film: Film, value: number | 'seen' | null) => {
    const next = { ...local }
    if (shared && typeof value === 'number') {
      saveDraft(
        person,
        withRating(
          loadDraft(person),
          { ...film, year: film.year ?? null },
          value,
        ),
      )
      delete next[film.id]
    } else {
      if (shared) saveDraft(person, withoutRating(loadDraft(person), film.id))
      if (value === null) delete next[film.id]
      else next[film.id] = value
    }
    setLocal(next)
    setOpen(null)
    // What is left to save, told as it changes: her shared Notas (as just
    // saved) and the rest kept here.
    const kept = shared ? Object.keys(loadDraft(person).ratings).length : 0
    onUnsaved(kept + Object.keys(next).length > 0)
  }
  const send = () => {
    sent.current = true
    if (shared) saveDraft(person, sending(loadDraft(person)))
    onUnsaved(false)
  }
  const draft: PendingDraft = { ...ratings, ...local }
  const unsaved = Object.keys(draft).length > 0
  useBeforeUnload(unsaved, sent)
  useEffect(() => {
    onUnsaved(unsaved && !sent.current)
  }, [onUnsaved, unsaved])
  const given = Object.values(draft).filter((v) => v !== 'seen').length
  return { draft, given, open, setOpen, mark, send }
}

function Grid({
  films,
  draft,
  open,
  onOpen,
  onEnd,
  rateFor,
}: {
  films: readonly Film[]
  draft: PendingDraft
  open: Film | null
  onOpen: (film: Film) => void
  onEnd?: () => void
  /** Pronto's address when the Dono rates for another Pessoa. */
  rateFor: string | null
}) {
  return (
    <VirtualGrid
      items={films}
      keyOf={(film) => film.id}
      columns={RATING_COLUMNS}
      estimateRow={RATING_ROW}
      onEnd={onEnd}
      label={GALLERY.films}
      className="grid grid-cols-3 gap-x-3 gap-y-5 min-[560px]:grid-cols-4 min-[1040px]:grid-cols-5"
      renderItem={(film) => (
        <Poster
          film={film}
          mark={draft[film.id] ?? film.seen ?? undefined}
          open={open?.id === film.id}
          onOpen={() => onOpen(film)}
          rateFor={rateFor}
        />
      )}
    />
  )
}

/** How far her Notas are from the ruler's minimum. */
const progressOf = (view: Page, given: number) =>
  GALLERY_RATING.progress(view.rated, view.needed, view.self, given)

/** Whose taste, for another Pessoa (her own page is just "Dar notas",
 * #1558), and the count of her Notas while nothing waits for Pronto:
 * with a draft, the count goes into the bar at the foot. Its line keeps
 * its room, hidden: with the grid in the first screen (#1596) the page
 * sits at its top, where scroll anchoring cannot hold the poster she just
 * graded in place (#968). */
function Whose({ view, drafting }: { view: Page; drafting: boolean }) {
  const as = GALLERY_RATING.as(view.name, view.self)
  return (
    <div className="flex min-w-0 flex-col">
      {as !== null && <p className="text-title-m">{as}</p>}
      <p
        className={`text-body-m text-fg-2 tabular-nums ${drafting ? 'invisible' : ''}`}
        aria-hidden={drafting || undefined}
      >
        {drafting ? '\u00a0' : progressOf(view, 0)}
      </p>
    </div>
  )
}

/** The way to bring her taste from another site (#1538): the folded
 * sources while she has nothing, then one line. With the ruler's minimum
 * of Notas (#1652) the line folds too, as the sources do: she needs it
 * less, and it pushed the grid down. */
function BringLine({ view }: { view: Page }) {
  const line = (
    <BringTaste
      person={view.person}
      name={view.name}
      self={view.self}
      open={view.rated === 0 && !view.imported}
    />
  )
  if (view.rated < view.needed) return line
  return (
    <FoldRow id="trazer-gosto" summary={BRING_TASTE.fold}>
      {line}
    </FoldRow>
  )
}

const notChildKey = (person: string) => `filmes-avaliar-nao-crianca:${person}`

/** Whether "Não é criança" shut the ask for `person` in this browser:
 * never before the page is on, nor without storage. */
function useNotChild(person: string) {
  const shut = useSyncExternalStore(
    subscribe,
    () => openStorage()?.getItem(notChildKey(person)) === 'sim',
    () => false,
  )
  const shutNow = () => {
    openStorage()?.setItem(notChildKey(person), 'sim')
    for (const changed of listeners) changed()
  }
  return [shut, shutNow] as const
}

/** "Luna é criança?" (#1222, #1278): one folded line above the grid
 * (#1596: open, its form pushed the first poster down), so a child's
 * first look is not the adult canon. Her birth year goes on her page's
 * form (`nascimento`), which comes back here at her age's "Classificação
 * até". "Não é criança" shuts it for her in this browser; without the
 * script, it stays. */
function AgeAsk({ view }: { view: Page }) {
  const { ageAsk } = GALLERY_RATING
  const live = useRouterHydrated()
  const [shut, shutNow] = useNotChild(view.person)
  if (shut) return null
  return (
    <div className={live ? '' : 'scripting:invisible'}>
      <FoldRow id="idade-avaliar" summary={ageAsk.summary(view.name)}>
        <p className="text-body-m text-pretty text-fg-2">
          {ageAsk.lead(view.name)}
        </p>
        <ActionForm
          values={{ voltar: 'avaliar' }}
          slug={view.person}
          action="nascimento"
          label={PERSON_CHILD_AGE.title}
          busy={PERSON_CHILD_AGE.saving}
          className="flex flex-col gap-md"
        >
          <ActionTextField
            name="ano"
            type="number"
            min={1900}
            max={2100}
            label={PERSON_CHILD_AGE.label}
            hint={PERSON_CHILD_AGE.hint}
          />
          <div className="flex flex-wrap items-center gap-sm">
            <Submit variant="commit">{PERSON_CHILD_AGE.save}</Submit>
            {live && (
              <Button variant="quiet" onClick={shutNow}>
                {ageAsk.notChild(view.name)}
              </Button>
            )}
          </div>
        </ActionForm>
      </FoldRow>
    </div>
  )
}

/** The strip of the open film and the pending count, at the foot. */
const RatingFilmSheet = lazy(async () => ({
  default: (await import('./film-view')).GalleryFilmSheet,
}))

function Foot({
  state,
  action,
  hide,
  sagaPending,
  progress,
}: {
  state: ReturnType<typeof useGalleryRatingDraft>
  action: string
  hide: (film: string) => void
  sagaPending: number
  /** Her Notas against the ruler's minimum, with the draft's apart. */
  progress: string
}) {
  const { draft, open, setOpen, mark, send } = state
  const [details, setDetails] = useState<string | null>(null)
  // The bar shows only with something to save, or an open strip (#1558):
  // no dead Pronto over the grid's last row.
  const drafting = Object.keys(draft).length > 0 || sagaPending > 0
  if (!open && !drafting) return null
  return (
    <div data-action-bar="" className={FOOT}>
      {open && (
        <RatingStrip
          key={open.id}
          title={open.title}
          value={draft[open.id] ?? open.seen ?? undefined}
          onRate={(n) => mark(open, n)}
          onSeen={() => mark(open, 'seen')}
          onSkip={() => {
            mark(open, null)
            hide(open.id)
          }}
          onDetails={() => setDetails(open.id)}
          onClose={() => setOpen(null)}
        />
      )}
      {drafting && (
        <RatingPending
          draft={draft}
          action={action}
          onSend={send}
          saga={sagaPending}
          progress={progress}
        />
      )}
      {details !== null && (
        <Suspense fallback={null}>
          <RatingFilmSheet
            key={details}
            id={details}
            onClose={() => setDetails(null)}
          />
        </Suspense>
      )}
    </div>
  )
}

/** The grid of the films not hidden, and "Mais filmes". */
function Films({
  films,
  state,
  more,
  hasMore,
  rateFor,
}: {
  films: readonly Film[]
  state: ReturnType<typeof useGalleryRatingDraft>
  more?: MorePages
  hasMore: boolean
  rateFor: string | null
}) {
  // The films "Não vi" took out live in this browser: until the script
  // reads them, a browser that runs it keeps the grid unseen, so a hidden
  // film never shows first for a moment (#968). Without the script, the
  // grid is there as the server drew it.
  const live = useRouterHydrated()
  return (
    <section
      aria-label={GALLERY.films}
      className={`flex min-w-0 flex-col gap-4 ${live ? '' : 'scripting:invisible'}`}
    >
      {films.length === 0 ? (
        <EmptyState icon="filter" title={GALLERY_RATING.empty}>
          {GALLERY.emptyHint}
        </EmptyState>
      ) : (
        <Grid
          films={films}
          draft={state.draft}
          open={state.open}
          onOpen={state.setOpen}
          onEnd={more && !more.failed ? more.more : undefined}
          rateFor={rateFor}
        />
      )}
      {hasMore && more && (
        <LoadMore
          loading={more.loading}
          failed={more.failed}
          skeletons={4}
          words={{
            more: GALLERY.more,
            loading: GALLERY.loadingMore,
            failed: GALLERY.moreFailed,
            retry: GALLERY.retry,
          }}
          onMore={more.more}
        />
      )}
    </section>
  )
}

type RatingPageProps = {
  view: Page
  gallery: GalleryView
  more?: MorePages
  search: RatingModeSearch
  arrivals?: boolean
  onSearch?: (next: RatingModeSearch, replace?: boolean) => void
  sagas?: ReactNode
  sagaPending?: number
}

/** Explorar's header in the rating mode (#1977): the Catálogo and
 * Lançamentos tabs with the mode switch (#1803) at their right when she
 * rates for herself, the way back only for a page she really came from
 * (Meu gosto) or the Pessoa she rates for, and the mode's lead. */
function RatingHeader({
  view,
  search,
  arrivals = false,
}: Pick<RatingPageProps, 'view' | 'search' | 'arrivals'>) {
  const back = useBack(ratingBack(view))
  const toExplore =
    back.href.split(/[?#]/)[0] === BACK_TO_EXPLORE.href && view.self
  return (
    <>
      {!toExplore && <ScreenBackLink back={back} />}
      <ExploreTabs
        current="catalog"
        arrivals={arrivals}
        aside={
          view.self && (
            <ModeSwitch
              current="rate"
              explore={exploreModeHref(search)}
              rate={ratingModeHref(search)}
            />
          )
        }
      />
      {/* The mode's lead, now that the header is Explorar's (#1977), and
          on a keyboard its keys. */}
      <p className="text-caption text-fg-2">
        {search.sagas === 'sim'
          ? GALLERY_RATING.sagasLead
          : GALLERY_RATING.lead}
        <span className="hidden min-[560px]:keyboard:inline">
          {' '}
          {GALLERY_RATING.keys}
        </span>
      </p>
    </>
  )
}

/** Dar notas' addresses for `search` (#1977): its filters, with the
 * implied "Já vi? Não", the address and the move to a change of them,
 * Pronto's address and the Sagas shelf's query. */
function ratingNav(
  search: RatingModeSearch,
  onSearch: RatingPageProps['onSearch'],
) {
  const filters = ratingFilters(search)
  const nextSearch = (next: GallerySearch) => ratingChange(next, search)
  return {
    filters,
    action: ratingModeHref(
      { ...search, feito: undefined, vistos: undefined, erro: undefined },
      RATING_MODE_SEND,
    ),
    hrefOf: (next: GallerySearch) => ratingModeHref(nextSearch(next)),
    go:
      onSearch &&
      ((next: GallerySearch, replace?: boolean) =>
        onSearch(nextSearch(next), replace)),
    sagaSearch: { ...nextSearch(filters), sagas: 'sim' as const },
  }
}

/** Explorar's filters in Dar notas, with the Sagas shelf first. */
function RatingFilters({
  view,
  gallery,
  search,
  onSearch,
  arrivals = false,
  nav,
}: Pick<
  RatingPageProps,
  'view' | 'gallery' | 'search' | 'onSearch' | 'arrivals'
> & { nav: ReturnType<typeof ratingNav> }) {
  return (
    <CatalogFilters
      gallery={gallery}
      search={nav.filters}
      onSearch={nav.go}
      arrivals={arrivals}
      rating={{
        person: view.person,
        hrefOf: nav.hrefOf,
        keep: {
          avaliar: '1',
          todos: '1',
          ...(search.pessoa && { pessoa: search.pessoa }),
        },
        lead: {
          label: GALLERY_RATING.sagas,
          href: ratingModeHref(nav.sagaSearch),
          current: search.sagas === 'sim',
          go: onSearch && (() => onSearch(nav.sagaSearch)),
        },
      }}
    />
  )
}

function RatingPage(props: RatingPageProps) {
  const { view, gallery, more, search, sagas, sagaPending = 0 } = props
  const state = useGalleryRatingDraft(
    view.person,
    view.self,
    search.feito !== undefined ? 'written' : search.erro && 'refused',
    search.pessoa,
  )
  const [hidden, hide] = useHidden(view.person)
  const drafting = Object.keys(state.draft).length > 0 || sagaPending > 0
  const nav = ratingNav(search, props.onSearch)
  return (
    <Column>
      <RatingHeader arrivals={props.arrivals} view={view} search={search} />
      <Whose view={view} drafting={drafting} />
      <BringLine view={view} />
      {view.askAge && <AgeAsk view={view} />}
      <Answer search={search} />
      <RatingFilters {...props} nav={nav} />
      {search.sagas === 'sim' ? (
        sagas
      ) : (
        <div className="flex flex-col gap-4">
          <ResultsHeader
            gallery={gallery}
            search={nav.filters}
            go={nav.go}
            hrefOf={nav.hrefOf}
          />
          <Warnings warnings={gallery.warnings ?? []} />
          <Films
            films={gallery.films.filter((film) => !hidden.has(film.id))}
            state={state}
            more={more}
            hasMore={gallery.more}
            rateFor={view.self ? null : nav.action}
          />
        </div>
      )}
      <Foot
        state={state}
        action={nav.action}
        hide={hide}
        sagaPending={sagaPending}
        progress={progressOf(view, state.given)}
      />
    </Column>
  )
}

function GalleryRatingScreen({
  arrivals,
  view,
  gallery,
  more,
  search,
  onSearch,
  sagas,
  sagaPending,
}: {
  /** The first page's: whose taste, or why not. */
  view: RatingModeView
  /** The Galeria the pages hold; null when the engine cannot run here. */
  gallery: GalleryView | null
  /** The next page; none, the grid holds what it has. */
  more?: MorePages
  search: RatingModeSearch
  /** Goes to the rating mode of `next` without loading the page again. */
  arrivals?: boolean
  onSearch?: (next: RatingModeSearch, replace?: boolean) => void
  sagas?: ReactNode
  /** The opened saga's films waiting for its Gravar (#1513). */
  sagaPending?: number
}) {
  if (view.kind === 'refused')
    return <Plain title={GALLERY_RATING.refusals[view.reason]} />
  if (view.kind === 'unavailable' || gallery === null)
    return (
      <Plain
        title={GALLERY_RATING.unavailable}
        hint={GALLERY_RATING.unavailableHint}
      />
    )
  return (
    <RatingPage
      key={view.person}
      arrivals={arrivals}
      view={view}
      gallery={gallery}
      more={more}
      search={search}
      onSearch={onSearch}
      sagas={sagas}
      sagaPending={sagaPending}
    />
  )
}

/** Dar notas in Explorar (#1977): its pages, the Sagas shelf and the
 * screen, loaded with this module only in the rating mode. */
export function RatingMode({
  search,
  arrivals,
  onSearch,
}: {
  search: RatingModeSearch
  arrivals: boolean
  onSearch: (next: RatingModeSearch, replace?: boolean) => void
}) {
  const list = useListPages(ratingModeQuery(search))
  const first = list.pages[0] ?? { kind: 'unavailable' as const }
  // The opened saga's films, counted in the Pronto bar (#1513).
  const [sagaPending, setSagaPending] = useState(0)
  const sagas = useOwnerSagas(
    first.kind === 'page' && !first.self ? first.person : undefined,
  )
  return (
    <GalleryRatingScreen
      arrivals={arrivals}
      view={first}
      gallery={galleryViewOf(
        list.pages.map((page) => (page?.kind === 'page' ? page.gallery : null)),
      )}
      more={list}
      search={search}
      onSearch={onSearch}
      sagas={
        first.kind === 'page' && (
          <SagaPicker
            key={first.person}
            {...sagas}
            name={first.self ? undefined : first.name}
            stayOnPage
            onPending={setSagaPending}
          />
        )
      }
      sagaPending={sagaPending}
    />
  )
}
