import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useHydrated } from '@tanstack/react-router'
import {
  RATING_MODE_PATH,
  RATING_MODE_SEND,
  ratingModeHref,
  unseenSearch,
  type RatingModeSearch,
} from '#/content/gallery-rating'
import { filtersOn, type GallerySearch } from '#/content/gallery-search'
import type { GalleryView } from '#/platform/gallery'
import type { RatingModeView } from '#/platform/gallery-rating'
import { openStorage } from './billboard-marks'
import { GalleryFilters } from './gallery-filters'
import { GALLERY } from './gallery.copy'
import { GALLERY_RATING } from './gallery-rating.copy'
import { buttonVariants } from './kit/button-variants'
import { useBeforeUnload } from './kit/leave-guard'
import { PageHead } from './kit/page-head'
import { GALLERY_SIZES } from './gallery-poster'
import { PosterCover, TapeCase } from './kit/tape-case'
import { MoreButton, type MorePages } from './kit/more-button'
import { VirtualGrid } from './kit/virtual-grid'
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
import { RatingPending, type PendingDraft } from './rating-pending'
import { RatingStrip } from './rating-strip'

// The Galeria's rating mode (#569, map #452): the films a Pessoa has not
// seen, most voted first, with the Galeria's filters. A tap on a poster
// opens the 1–10 strip at the foot of the screen; a Nota or "Vi, sem nota"
// goes to the draft, which "Pronto" writes in one commit. "Não vi" is no
// Fact: the film leaves the grid for that Pessoa in this browser only
// (localStorage, so the page works without it). When the Dono rates for
// herself, her Notas wait in the one draft Dar notas keeps too (#923): a
// Nota given there is pending here, and this Pronto writes it. Anything in
// the draft, hers in the shared one too, asks before she leaves (#968): the
// browser's own question here, the route's for its links; the count of her
// Notas says apart the ones not written yet. The grid grows as it scrolls,
// as the Galeria's (#894).

type Film = GalleryView['films'][number]

/** The grid's columns, as its classes lay them out (the Galeria's). */
const RATING_COLUMNS = [
  { from: 0, count: 3 },
  { from: 560, count: 4 },
  { from: 1040, count: 5 },
]

/** A row of posters before it is measured. */
const RATING_ROW = 230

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

function Poster({
  film,
  mark,
  open,
  onOpen,
}: {
  film: Film
  mark?: number | 'seen'
  open: boolean
  onOpen: () => void
}) {
  const name = GALLERY.poster(film.title, film.year)
  return (
    <div className="flex min-w-0 flex-col">
      <button
        type="button"
        aria-expanded={open}
        aria-label={
          mark === undefined ? name : `${name}, ${GALLERY_RATING.marked(mark)}`
        }
        onClick={onOpen}
        className="group flex cursor-pointer flex-col gap-xs rounded-case text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      >
        <TapeCase
          className={`w-full transition-transform group-hover:-translate-y-0.5 ${open ? 'outline-2 outline-offset-2 outline-ink' : ''}`}
          cover={
            <>
              <PosterCover
                src={film.poster}
                title={film.title}
                alt=""
                sizes={GALLERY_SIZES}
                load="lazy"
              />
              {mark !== undefined && (
                <span className="absolute right-xs bottom-xs rounded-pill bg-sticker-orange px-sm font-display text-label text-on-sticker uppercase">
                  {GALLERY_RATING.marked(mark)}
                </span>
              )}
            </>
          }
        />
        <span className="line-clamp-2 font-display text-meta-strong text-ink">
          {film.title}
        </span>
        <span className="text-meta text-ink-2 tabular-nums">{film.year}</span>
      </button>
    </div>
  )
}

function Plain({ title, hint }: { title: string; hint?: string }) {
  return (
    <main className="mx-auto flex w-full max-w-[720px] flex-col gap-xl px-2xl py-3xl">
      <PageHead title={GALLERY_RATING.title} />
      <p className="font-display text-row-title">{title}</p>
      {hint && <p className="text-ink-2">{hint}</p>}
    </main>
  )
}

/** What the last Pronto came back with. */
function Answer({ search }: { search: RatingModeSearch }) {
  const text =
    search.erro !== undefined
      ? GALLERY_RATING.refusals[search.erro]
      : search.feito !== undefined
        ? GALLERY_RATING.written(search.feito)
        : null
  if (text === null) return null
  return (
    <p role="status" className="font-display text-row-title">
      {text}
    </p>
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
}: {
  films: readonly Film[]
  draft: PendingDraft
  open: Film | null
  onOpen: (film: Film) => void
  onEnd?: () => void
}) {
  return (
    <VirtualGrid
      items={films}
      keyOf={(film) => film.id}
      columns={RATING_COLUMNS}
      estimateRow={RATING_ROW}
      onEnd={onEnd}
      label={GALLERY.films}
      className="grid grid-cols-3 gap-x-lg gap-y-xl min-[560px]:grid-cols-4 min-[1040px]:grid-cols-5"
      renderItem={(film) => (
        <Poster
          film={film}
          mark={draft[film.id]}
          open={open?.id === film.id}
          onOpen={() => onOpen(film)}
        />
      )}
    />
  )
}

/** Whose taste, how far her Notas are from the ruler's minimum, and on
 * the phone the button that opens the filters' sheet. */
function Whose({
  view,
  on,
  given,
}: {
  view: Page
  on: number
  /** The Notas of the draft, said apart from the written ones (#968). */
  given: number
}) {
  return (
    <div className="flex items-end justify-between gap-md">
      <div className="flex flex-col gap-2xs">
        <p className="font-display text-row-title">
          {GALLERY_RATING.as(view.name, view.self)}
        </p>
        <p className="text-ink-2 tabular-nums">
          {GALLERY_RATING.progress(view.rated, view.needed, view.self, given)}
        </p>
      </div>
      <button
        type="button"
        popoverTarget="filtros"
        className={buttonVariants({
          variant: 'option',
          className: 'min-[900px]:hidden',
        })}
      >
        {GALLERY.filtersOn(on)}
      </button>
    </div>
  )
}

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
}: {
  state: ReturnType<typeof useDraft>
  action: string
  hide: (film: string) => void
}) {
  const { draft, open, setOpen, mark, send } = state
  return (
    <div
      data-action-bar=""
      className="sticky bottom-0 z-10 flex flex-col gap-md rounded-t-panel border-x border-t border-rule bg-surface px-lg pt-sm pb-bar-safe"
    >
      {open && (
        <RatingStrip
          key={open.id}
          title={open.title}
          value={draft[open.id]}
          onRate={(n) => mark(open, n)}
          onSeen={() => mark(open, 'seen')}
          onSkip={() => {
            mark(open, null)
            hide(open.id)
          }}
          onClose={() => setOpen(null)}
        />
      )}
      <RatingPending draft={draft} action={action} onSend={send} />
    </div>
  )
}

/** The grid of the films not hidden, and "Mais filmes". */
function Films({
  films,
  state,
  more,
  hasMore,
}: {
  films: readonly Film[]
  state: ReturnType<typeof useDraft>
  more?: MorePages
  hasMore: boolean
}) {
  // The films "Não vi" took out live in this browser: until the script
  // reads them, a browser that runs it keeps the grid unseen, so a hidden
  // film never shows first for a moment (#968). Without the script, the
  // grid is there as the server drew it.
  const live = useHydrated()
  return (
    <section
      aria-label={GALLERY.films}
      className={`flex min-w-0 flex-col gap-xl ${live ? '' : 'scripting:invisible'}`}
    >
      {films.length === 0 ? (
        <p className="font-display text-row-title">{GALLERY_RATING.empty}</p>
      ) : (
        <Grid
          films={films}
          draft={state.draft}
          open={state.open}
          onOpen={state.setOpen}
          onEnd={more && !more.failed ? more.more : undefined}
        />
      )}
      {hasMore && more && (
        <MoreButton
          more={more}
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
}

function RatingPage({
  view,
  gallery,
  more,
  search,
  onSearch,
  onUnsaved,
}: RatingPageProps) {
  const state = useDraft(
    view.person,
    view.self,
    search.feito !== undefined ? 'written' : search.erro && 'refused',
    onUnsaved,
  )
  const [hidden, hide] = useHidden(view.person)
  const { keep, filters } = queryOf(search)
  const go =
    onSearch &&
    ((next: GallerySearch) => {
      const { visto: _v, ...rest } = next
      onSearch({ ...rest, ...keep })
    })
  return (
    <main className="mx-auto flex w-full max-w-[720px] flex-col gap-xl px-2xl pt-xl pb-3xl min-[900px]:max-w-[1040px]">
      <div className="flex flex-col gap-2xs">
        <PageHead title={GALLERY_RATING.title} lead={GALLERY_RATING.lead} />
        <p className="hidden text-meta text-ink-2 min-[560px]:keyboard:block">
          {GALLERY_RATING.keys}
        </p>
      </div>
      <Whose view={view} on={filtersOn(filters)} given={state.given} />
      <Answer search={search} />
      <div className="flex flex-col gap-xl min-[900px]:grid min-[900px]:grid-cols-[240px_1fr] min-[900px]:items-start min-[900px]:gap-3xl">
        <GalleryFilters
          options={gallery.options}
          search={filters}
          onSearch={go}
          path={RATING_MODE_PATH}
          keep={keep}
          marks={false}
        />
        <Films
          films={gallery.films.filter((film) => !hidden.has(film.id))}
          state={state}
          more={more}
          hasMore={gallery.more}
        />
      </div>
      <Foot
        state={state}
        action={ratingModeHref({ ...keep, ...filters }, RATING_MODE_SEND)}
        hide={hide}
      />
    </main>
  )
}

export function GalleryRatingScreen({
  view,
  gallery,
  more,
  search,
  onSearch,
  onUnsaved,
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
    />
  )
}
