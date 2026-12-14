import { BACK_TO_EXPLORE } from './navigation'
import { rateModeSubmit } from '#/content/taste-mutations'
import { MutationForm } from './post-form'
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { useHydrated } from '@tanstack/react-router'
import { ratingField } from '#/content/rating-form'
import {
  RATING_MODE_PATH,
  RATING_MODE_SEND,
  ratingModeHref,
  unseenSearch,
  type RatingModeSearch,
  type GallerySearch,
} from '#/content/gallery-search'
import { filmRatingPath } from '#/content/releases-address'
import type { GalleryView, RatingModeView } from '#/platform/catalog-search'
import { BringTaste } from './bring-taste'
import { BRING_TASTE } from './session-actions'
import { FoldRow } from './ds/fold-row'
import { openStorage } from './billboard-marks'
import {
  GalleryFilterBar,
  GalleryShelves,
  GalleryTitleSearch,
  FOOT,
  GALLERY_SIZES,
  SeenSeal,
} from './gallery'
import { GALLERY, GALLERY_RATING } from './gallery-query'
import { buttonClass } from './ds/button-class'
import { cx } from './ds/cx'
import { AppLink, Button } from './ds/button'
import { Select } from './ds/field'
import { EmptyState } from './ds/empty-state'
import { Notice } from './ds/notice'
import { LoadMore } from './ds/load-more'
import { PageHeader } from './ds/page-header'
import { Poster as PosterImage } from './ds/poster'
import { useBeforeUnload } from './leave'
import type { MorePages } from './social-page'
import { useBack } from './came-from'
import { ActionForm, Submit, ActionTextField } from './person-parts'
import { PERSON_CHILD_AGE } from './taste-labels'
import { VirtualGrid } from './ds/virtual-grid'
import {
  loadDraft,
  parseDraft,
  saveDraft,
  sending,
  settle,
  storedDraft,
  subscribeDraft,
  withoutRating,
  withRating,
} from './rating-draft'
import { RatingPending, type PendingDraft } from './ratings'
import { RatingStrip } from './rating-strip'

/** Where the way back goes when the app does not know the way in: the
 * page of the Pessoa she rates for (#1102), else Explorar. A filter
 * reloads the page with the same `pessoa=`, so the way back never falls
 * to Explorar under her. */
const ratingBack = (view: { person: string; name: string; self: boolean }) =>
  view.self
    ? BACK_TO_EXPLORE
    : { href: `/pessoas/${view.person}`, label: view.name }

// The Galeria's rating mode (#569, map #452): the films a Pessoa has not
// seen, most voted first, with the Galeria's filters. A tap on a poster
// opens the 1–10 strip at the foot of the screen; a Nota (seen is said
// with one, #1542)
// goes to the draft, which "Pronto" writes in one commit. "Não vi" is no
// Fact: the film leaves the grid for that Pessoa in this browser only
// (localStorage, so the page works without it). When the Dono rates for
// herself, her Notas wait in the one draft Dar notas keeps too (#923): a
// Nota given there is pending here, and this Pronto writes it. Anything in
// the draft, hers in the shared one too, asks before she leaves (#968): the
// browser's own question here, the route's for its links; the count of her
// Notas says apart the ones not written yet. The grid grows as it scrolls,
// as the Galeria's (#894). Redrawn on the design system in #992: the way
// back to Explorar above the title (the foot hides the tabs on the
// phone), whose Notas and how many, then the grid of posters. Without
// the script, each cover is a link to the film page's Nota scale, or,
// for another Pessoa, opens a form that writes hers (#1280). Dar notas
// is this page (#1508): Explorar in rating mode, with its title search,
// shelves, quick filters and order, every link to this page. Its own
// shelf, Sagas, opens the Sagas picker (`sagas`, the SagaPicker) in
// place of the grid; any other filter or shelf goes back to the grid.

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
      <MutationForm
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
      </MutationForm>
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
  const live = useHydrated()
  const name = GALLERY.poster(film.title, film.year)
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
function useDraft(
  person: string,
  shared: boolean,
  settled: 'written' | 'refused' | undefined,
  onUnsaved?: (unsaved: boolean) => void,
) {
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
      saveDraft(person, withRating(loadDraft(person), film, value))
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
    onUnsaved?.(kept + Object.keys(next).length > 0)
  }
  const send = () => {
    sent.current = true
    if (shared) saveDraft(person, sending(loadDraft(person)))
    onUnsaved?.(false)
  }
  const draft: PendingDraft = { ...ratings, ...local }
  const unsaved = Object.keys(draft).length > 0
  useBeforeUnload(unsaved, sent)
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
          mark={draft[film.id]}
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
  const live = useHydrated()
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

/** The count of the sheet asks for the films she has not seen. */
const unseenOnly = (draft: GallerySearch): GallerySearch => ({
  ...draft,
  visto: 'nao',
})

/** The page's query split: whose taste (`keep`) and the filters. */
function queryOf(search: RatingModeSearch) {
  const keep: Record<string, string> =
    search.pessoa === undefined ? {} : { pessoa: search.pessoa }
  const { visto: _seen, ...filters } = unseenSearch(search)
  return { keep, filters }
}

/** The strip of the open film and the pending count, at the foot. */
function Foot({
  state,
  action,
  hide,
  sagaPending,
  progress,
}: {
  state: ReturnType<typeof useDraft>
  action: string
  hide: (film: string) => void
  sagaPending: number
  /** Her Notas against the ruler's minimum, with the draft's apart. */
  progress: string
}) {
  const { draft, open, setOpen, mark, send } = state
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
          value={draft[open.id]}
          onRate={(n) => mark(open, n)}
          onSkip={() => {
            mark(open, null)
            hide(open.id)
          }}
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
  state: ReturnType<typeof useDraft>
  more?: MorePages
  hasMore: boolean
  rateFor: string | null
}) {
  // The films "Não vi" took out live in this browser: until the script
  // reads them, a browser that runs it keeps the grid unseen, so a hidden
  // film never shows first for a moment (#968). Without the script, the
  // grid is there as the server drew it.
  const live = useHydrated()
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
  onSearch?: (next: RatingModeSearch) => void
  onUnsaved?: (unsaved: boolean) => void
  sagas?: ReactNode
  sagaPending?: number
}

/** The mode's title, its lead (the shelf's: the grid's or the
 * Sagas', #1558) and, on a keyboard, its keys. */
function RatingHeader({ view, sagas }: { view: Page; sagas: boolean }) {
  const back = useBack(ratingBack(view))
  return (
    <div className="flex flex-col">
      <PageHeader
        title={GALLERY_RATING.title}
        lead={sagas ? GALLERY_RATING.sagasLead : GALLERY_RATING.lead}
        back={back}
      />
      <p className="mt-1 hidden text-caption text-fg-2 min-[560px]:keyboard:block">
        {GALLERY_RATING.keys}
      </p>
    </div>
  )
}

/** The rating mode's address of a Galeria query, with whose taste. */
const hrefFor =
  (keep: Record<string, string>) =>
  ({ visto: _v, ...next }: GallerySearch) =>
    ratingModeHref({ ...next, ...keep })

/** The title search, the shelves (Sagas first) and the quick bar. */
function RatingFilters({
  gallery,
  search,
  filters,
  keep,
  person,
  go,
  onSearch,
}: {
  gallery: GalleryView
  search: RatingModeSearch
  filters: GallerySearch
  keep: Record<string, string>
  person: string
  go?: (next: GallerySearch) => void
  onSearch?: (next: RatingModeSearch) => void
}) {
  const hrefOf = hrefFor(keep)
  const sagasOn = search.sagas === 'sim'
  // On the Sagas shelf only the shelves row stays (#1595): the title
  // search and the filter rows read films, never sagas, and the Sagas
  // picker has its own search.
  return (
    <>
      {!sagasOn && (
        <GalleryTitleSearch search={filters} go={go} hrefOf={hrefOf} />
      )}
      <GalleryShelves
        search={sagasOn ? {} : filters}
        topRated={gallery.options.topRated.size}
        go={go}
        hrefOf={hrefOf}
        lead={{
          label: GALLERY_RATING.sagas,
          href: ratingModeHref({ ...keep, sagas: 'sim' }),
          current: sagasOn,
          go: onSearch && (() => onSearch({ ...keep, sagas: 'sim' })),
        }}
      />
      {!sagasOn && (
        <div className="sticky top-0 z-[5] -mx-4 border-b border-line bg-canvas px-4">
          <GalleryFilterBar
            options={gallery.options}
            search={filters}
            onSearch={go}
            path={RATING_MODE_PATH}
            keep={keep}
            person={person}
            countOf={unseenOnly}
            marks={false}
            shelves
            quick
            sort
            hrefOf={hrefOf}
          />
        </div>
      )}
    </>
  )
}

function RatingPage({
  view,
  gallery,
  more,
  search,
  onSearch,
  onUnsaved,
  sagas,
  sagaPending = 0,
}: RatingPageProps) {
  const state = useDraft(
    view.person,
    view.self,
    search.feito !== undefined ? 'written' : search.erro && 'refused',
    onUnsaved,
  )
  const [hidden, hide] = useHidden(view.person)
  const drafting = Object.keys(state.draft).length > 0 || sagaPending > 0
  const { keep, filters } = queryOf(search)
  const action = ratingModeHref({ ...keep, ...filters }, RATING_MODE_SEND)
  const go =
    onSearch &&
    ((next: GallerySearch) => {
      const { visto: _v, ...rest } = next
      onSearch({ ...rest, ...keep })
    })
  return (
    <Column>
      <RatingHeader view={view} sagas={search.sagas === 'sim'} />
      <Whose view={view} drafting={drafting} />
      <BringLine view={view} />
      {view.askAge && <AgeAsk view={view} />}
      <Answer search={search} />
      <RatingFilters
        gallery={gallery}
        search={search}
        filters={filters}
        keep={keep}
        person={view.person}
        go={go}
        onSearch={onSearch}
      />
      {search.sagas === 'sim' ? (
        sagas
      ) : (
        <div className="flex flex-col gap-4">
          <Films
            films={gallery.films.filter((film) => !hidden.has(film.id))}
            state={state}
            more={more}
            hasMore={gallery.more}
            rateFor={view.self ? null : action}
          />
        </div>
      )}
      <Foot
        state={state}
        action={action}
        hide={hide}
        sagaPending={sagaPending}
        progress={progressOf(view, state.given)}
      />
    </Column>
  )
}

export function GalleryRatingScreen({
  view,
  gallery,
  more,
  search,
  onSearch,
  onUnsaved,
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
  onSearch?: (next: RatingModeSearch) => void
  /** Whether the draft holds anything, for the route's leave question. */
  onUnsaved?: (unsaved: boolean) => void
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
      view={view}
      gallery={gallery}
      more={more}
      search={search}
      onSearch={onSearch}
      onUnsaved={onUnsaved}
      sagas={sagas}
      sagaPending={sagaPending}
    />
  )
}
