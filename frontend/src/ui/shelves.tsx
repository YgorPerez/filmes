import { AppLink } from '#/ui/app-link'
import { useCallback, useEffect, useState } from 'react'
import { RATING_MODE_PATH } from '#/content/gallery-rating'
import { SHELVES_NOW_PATH } from '#/content/paths'
import { filmPath } from '#/content/releases-address'
import { ROW_MAX, shelfPath } from '#/content/shelf-address'
import type {
  HomeShelves,
  ShelfFilm,
  ShelfPageView,
  ShelfView,
} from '#/platform/shelves'
import { buttonClass } from './ds/button-class'
import { PosterCard, PosterCardSkeleton } from './ds/poster-card'
import { ShelfItem, ShelfRow, ShelfRowSkeleton } from './ds/shelf-row'
import { SHELVES } from './shelves.copy'

// The Prateleiras (#654): one titled row of poster cards per shelf of the
// engine (#653), each card a link to the film's page (#472). A row scrolls
// sideways (a swipe, the wheel, or Tab through its links); it holds the 12
// films the engine gives, never more. Redrawn on the design system's shelf
// row in #992. Each card says her Nota prevista, when there is one, and a
// row opens on films no row above it showed (#1228): the engine ranks each
// shelf on its own, so "Da sua lista" could open on the films "Para você"
// opens on, and the page moves those to the end of the later row. While
// the engine ranks them, two shelves' skeletons; below the Notas minimum
// no skeleton, since no row will come (#1365). A Dono
// with few Notas reads why she has none and goes to Dar notas; with no
// shelf, she reads that they did not come (#1042: before, nothing, and she
// could not find them).
//
// Each shelf keeps up to 100 films (#1479): a row whose shelf has more
// than its first page has "Ver todos" beside its arrows, to the shelf's
// own page. Near its end the row brings 12 more by itself (`load`), up to
// `ROW_MAX`, and then ends in a "Ver todos" card; the same on a phone and
// a desktop. Without the script, or a page that did not come, the row
// ends in the card where it stops. The films a later page brings that the
// row already shows are left out.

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

/** Where she stands toward the shelves: her Notas and the goal. */
export type ShelvesGoal = { ratings: number; needed: number }

/** Why there is no shelf, in the place the rows would be. */
function NoShelf({
  goal,
  hidden,
}: {
  goal: ShelvesGoal | null
  hidden: boolean
}) {
  if (!hidden) return <p className="text-body-m text-fg-2">{SHELVES.none}</p>
  return (
    <section
      aria-labelledby="prateleiras-titulo"
      className="flex flex-col items-start gap-3 rounded-md border border-line bg-raised p-4 font-ui text-fg"
    >
      <h2 id="prateleiras-titulo" className="text-title-s">
        {SHELVES.fewTitle}
      </h2>
      <p className="text-body-m text-pretty text-fg-2">
        {SHELVES.few(goal?.ratings ?? null, goal?.needed ?? null)}
      </p>
      <AppLink
        href={RATING_MODE_PATH}
        className={buttonClass({ variant: 'secondary' })}
      >
        {SHELVES.rate}
      </AppLink>
    </section>
  )
}

/** Reads a page of the shelf `slug` from `cursor`: 'unknown' or null
 * when it did not come. */
export type ShelfLoader = (
  slug: string,
  cursor: number,
) => Promise<ShelfPageView | 'unknown' | null>

/** Her shelves, one row each; why there is none when hidden or empty. */
export function Shelves({
  shelves,
  goal = null,
  load,
}: {
  shelves: HomeShelves
  /** Her Notas and the goal, for the line of a Dono with few. */
  goal?: ShelvesGoal | null
  /** Brings more films to a row near its end; without it, each row
   * holds its first page. */
  load?: ShelfLoader
}) {
  if (shelves.hidden || shelves.shelves.length === 0)
    return <NoShelf goal={goal} hidden={shelves.hidden} />
  const rows = staggerOpenings(shelves.shelves)
  return (
    <div className="flex flex-col gap-8 font-ui text-fg">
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
      title={shelf.title}
      aside={
        hasMore && (
          <AppLink
            href={shelfPath(shelf.slug)}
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
          <FilmCard film={film} priority={first && i < 3} />
        </ShelfItem>
      ))}
      {row.busy && (
        <ShelfItem>
          <PosterCardSkeleton />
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

function FilmCard({ film, priority }: { film: ShelfFilm; priority: boolean }) {
  return (
    <PosterCard
      href={filmPath(film.id)}
      film={{
        title: film.title,
        year: film.year,
        posterUrl: film.poster,
        predicted: film.predicted,
        confidence: film.confidence,
      }}
      priority={priority}
    />
  )
}

/** The card a row ends in: the way to every film of the shelf. */
function SeeAllCard({ shelf }: { shelf: ShelfView }) {
  return (
    <AppLink
      href={shelfPath(shelf.slug)}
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
 * screen reader. Without the script the rows never stream in (#1280): no
 * shape then, but the way to the home with them drawn by the server. */
export function ShelvesLoading() {
  return (
    <>
      <div
        aria-busy="true"
        className="hidden flex-col gap-8 font-ui scripting:flex"
      >
        <p role="status" className="sr-only">
          {SHELVES.loading}
        </p>
        <ShelfRowSkeleton />
        <ShelfRowSkeleton />
      </div>
      <noscript>
        <p className="flex flex-col items-start gap-3 font-ui text-body-m text-fg-2">
          {SHELVES.noScript}
          <AppLink
            href={SHELVES_NOW_PATH}
            className={buttonClass({ variant: 'secondary' })}
          >
            {SHELVES.noScriptLink}
          </AppLink>
        </p>
      </noscript>
    </>
  )
}
