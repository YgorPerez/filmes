import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from 'react'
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
import { PageHead } from './kit/page-head'
import { GALLERY_SIZES } from './gallery-poster'
import { PosterCover, TapeCase } from './kit/tape-case'
import { RatingPending, type PendingDraft } from './rating-pending'
import { RatingStrip } from './rating-strip'

// The Galeria's rating mode (#569, map #452): the films a Pessoa has not
// seen, most voted first, with the Galeria's filters. A tap on a poster
// opens the 1–10 strip at the foot of the screen; a Nota or "Vi, sem nota"
// goes to the draft, which "Pronto" writes in one commit. "Não vi" is no
// Fact: the film leaves the grid for that Pessoa in this browser only
// (localStorage, so the page works without it). Leaving with a draft asks
// first: the browser's own question here, the route's for its links.

type Film = GalleryView['films'][number]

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

/** The browser asks before a page with a draft goes away, but not for
 * Pronto's own POST (`sent`, set as it leaves). */
function useLeaveGuard(pending: boolean, sent: RefObject<boolean>) {
  useEffect(() => {
    if (!pending) return
    const ask = (event: BeforeUnloadEvent) => {
      if (!sent.current) event.preventDefault()
    }
    window.addEventListener('beforeunload', ask)
    return () => window.removeEventListener('beforeunload', ask)
  }, [pending, sent])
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
    <li className="flex min-w-0 flex-col">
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
    </li>
  )
}

/** A link that, with the JavaScript (`go`), goes there without loading
 * the page again. */
function GoLink({
  href,
  go,
  children,
}: {
  href: string
  go?: () => void
  children: ReactNode
}) {
  return (
    <a
      href={href}
      onClick={
        go &&
        ((event) => {
          event.preventDefault()
          go()
        })
      }
      className={buttonVariants({
        variant: 'option',
        className: 'self-center',
      })}
    >
      {children}
    </a>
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

/** The draft and the strip: which film is open, and what each holds. */
function useDraft(onPending?: (count: number) => void) {
  const [draft, setDraft] = useState<PendingDraft>({})
  const [open, setOpen] = useState<Film | null>(null)
  const sent = useRef(false)
  useLeaveGuard(Object.keys(draft).length > 0, sent)
  const mark = (film: string, value: number | 'seen' | null) => {
    const next = { ...draft }
    if (value === null) delete next[film]
    else next[film] = value
    setDraft(next)
    onPending?.(Object.keys(next).length)
    setOpen(null)
  }
  const send = () => {
    sent.current = true
    onPending?.(0)
  }
  return { draft, open, setOpen, mark, send }
}

function Grid({
  films,
  draft,
  open,
  onOpen,
}: {
  films: readonly Film[]
  draft: PendingDraft
  open: Film | null
  onOpen: (film: Film) => void
}) {
  return (
    <ul
      aria-label={GALLERY.films}
      className="grid grid-cols-3 gap-x-lg gap-y-xl min-[560px]:grid-cols-4 min-[1040px]:grid-cols-5"
    >
      {films.map((film) => (
        <Poster
          key={film.id}
          film={film}
          mark={draft[film.id]}
          open={open?.id === film.id}
          onOpen={() => onOpen(film)}
        />
      ))}
    </ul>
  )
}

/** Whose taste, how far her Notas are from the ruler's minimum, and on
 * the phone the button that opens the filters' sheet. */
function Whose({ view, on }: { view: Page; on: number }) {
  return (
    <div className="flex items-end justify-between gap-md">
      <div className="flex flex-col gap-2xs">
        <p className="font-display text-row-title">
          {GALLERY_RATING.as(view.name, view.self)}
        </p>
        <p className="text-ink-2 tabular-nums">
          {GALLERY_RATING.progress(view.rated, view.needed, view.self)}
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
    <div className="sticky bottom-[calc(68px+env(safe-area-inset-bottom))] z-10 flex flex-col gap-md rounded-t-panel border-x border-t border-rule bg-surface px-lg py-sm min-[900px]:bottom-0">
      {open && (
        <RatingStrip
          key={open.id}
          title={open.title}
          value={draft[open.id]}
          onRate={(n) => mark(open.id, n)}
          onSeen={() => mark(open.id, 'seen')}
          onSkip={() => {
            mark(open.id, null)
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
}: {
  films: readonly Film[]
  state: ReturnType<typeof useDraft>
  more: ReactNode
}) {
  return (
    <section
      aria-label={GALLERY.films}
      className="flex min-w-0 flex-col gap-xl"
    >
      {films.length === 0 ? (
        <p className="font-display text-row-title">{GALLERY_RATING.empty}</p>
      ) : (
        <Grid
          films={films}
          draft={state.draft}
          open={state.open}
          onOpen={state.setOpen}
        />
      )}
      {more}
    </section>
  )
}

function RatingPage({
  view,
  gallery,
  search,
  onSearch,
  onPending,
}: {
  view: Page
  gallery: GalleryView
  search: RatingModeSearch
  onSearch?: (next: RatingModeSearch, hash?: string) => void
  onPending?: (count: number) => void
}) {
  const state = useDraft(onPending)
  const [hidden, hide] = useHidden(view.person)
  const { keep, filters } = queryOf(search)
  const go =
    onSearch &&
    ((next: GallerySearch) => {
      const { visto: _v, ...rest } = next
      onSearch({ ...rest, ...keep })
    })
  const nextPage = { ...keep, ...filters, paginas: (search.paginas ?? 1) + 1 }
  return (
    <main className="mx-auto flex w-full max-w-[720px] flex-col gap-xl px-2xl pt-xl pb-3xl min-[900px]:max-w-[1040px]">
      <PageHead title={GALLERY_RATING.title} lead={GALLERY_RATING.lead} />
      <Whose view={view} on={filtersOn(filters)} />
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
          more={
            gallery.more && (
              <GoLink
                href={ratingModeHref(nextPage)}
                go={go && (() => go(nextPage))}
              >
                {GALLERY.more}
              </GoLink>
            )
          }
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
  search,
  onSearch,
  onPending,
}: {
  view: RatingModeView
  search: RatingModeSearch
  /** With the JavaScript: goes to the rating mode of `next` without
   * loading the page again. */
  onSearch?: (next: RatingModeSearch, hash?: string) => void
  /** How many films the draft holds, for the route's leave question. */
  onPending?: (count: number) => void
}) {
  if (view.kind === 'refused')
    return <Plain title={GALLERY_RATING.refusals[view.reason]} />
  if (view.kind === 'unavailable' || view.gallery === null)
    return (
      <Plain
        title={GALLERY_RATING.unavailable}
        hint={GALLERY_RATING.unavailableHint}
      />
    )
  return (
    <RatingPage
      view={view}
      gallery={view.gallery}
      search={search}
      onSearch={onSearch}
      onPending={onPending}
    />
  )
}
