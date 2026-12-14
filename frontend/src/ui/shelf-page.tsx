import { AppLink } from './ds/button'
import { filmPath } from '#/content/releases-address'
import type { ShelfFilm } from '#/platform/shelves'
import { buttonClass } from './ds/button-class'
import { EmptyState } from './ds/empty-state'
import { LoadMore } from './ds/load-more'
import { PosterCard, PosterCardSkeleton } from './ds/poster-card'
import { SkeletonText } from './ds/skeleton'
import type { MorePages } from './more-button'
import { VirtualGrid, type GridColumns } from './ds/virtual-grid'
import { SHELF_PAGE } from './setup-steps'
import { SocialPage } from './social-page'

// The shelf label, DESIGN.md's signature: the black rail with the light
// label inside, the night's request as one line of items split by coloured
// dots (orange, green, pink, repeating), and the Dono's words in marker on
// the yellow paper beside it. A screen reader gets the whole request from
// the `aria-label`; the items and the dots are hidden from it (The Shelf
// Label Rule). What she added later (an acrescentar of the Cartaz) goes on
// papers of its own under the first, tilted the other way (#272).

const DOTS = ['bg-sticker-orange', 'bg-sticker-green', 'bg-sticker-pink']

/** An item of the label, after its dot. On the wrapping label, each dot
 * goes with the item after it, so a line never ends on a dot. */
function LabelItem({
  item,
  index,
  single,
}: {
  item: string
  index: number
  single: boolean
}) {
  const dot = single
    ? 'mx-sm mb-0.5 inline-block size-2 align-middle'
    : 'size-2 shrink-0'
  const mark = index > 0 && (
    <span
      aria-hidden="true"
      className={`${dot} rounded-round ${DOTS[(index - 1) % DOTS.length]}`}
    />
  )
  if (single)
    return (
      <>
        {mark}
        <span aria-hidden="true">{item}</span>
      </>
    )
  return (
    <span aria-hidden="true" className="flex min-w-0 items-center gap-x-sm">
      {mark}
      <span>{item}</span>
    </span>
  )
}

/** The night's request on the shelf label. `label` is what a screen reader
 * hears, with the words spelled out, when not the items in a row. */
export function ShelfLabel({
  items,
  label,
  note,
  added = [],
  compact = false,
  single = false,
  tag,
}: {
  items: readonly string[]
  label?: string
  /** What the Dono said, on the yellow paper; none without it. */
  note?: string | null
  /** What she added since, each on its own paper, after `note`. */
  added?: readonly string[]
  /** 15px on the label and 16px on the paper: Claude's inline card and
   * the top of its fullscreen. `narrow`: the full label, and the paper
   * compact on a phone, as the fullscreen's: the host without one (#351). */
  compact?: boolean | 'narrow'
  /** One line, cut with an ellipsis: the top of Claude's fullscreen on a
   * phone, where the label is all that stays fixed (#277). */
  single?: boolean
  /** A short word beside the label, in meta: the version ("v2"). */
  tag?: string
}) {
  return (
    <div className="flex flex-col items-start gap-xs">
      <div className="flex max-w-full items-center gap-sm">
        <div
          role="img"
          aria-label={label ?? items.join(' · ')}
          className="min-w-0 rounded-rail bg-case p-1.25"
        >
          {/* `text-shelf`, not `text-shelf-label`: the colour of the same name
           * would paint the text in the label's own colour. */}
          <p
            className={`rounded-plate bg-shelf-label px-md pt-1.75 pb-xs font-display text-on-sticker uppercase ${
              compact === true ? 'text-shelf-compact' : 'text-shelf'
            } ${single ? 'truncate' : 'flex flex-wrap items-center gap-x-sm gap-y-2xs'}`}
          >
            {items.map((item, index) => (
              <LabelItem key={item} item={item} index={index} single={single} />
            ))}
          </p>
        </div>
        {tag && (
          <span className="shrink-0 font-display text-meta text-ink-2">
            {tag}
          </span>
        )}
      </div>
      {note && <HandNote compact={compact}>{note}</HandNote>}
      {added.map((words) => (
        <HandNote key={words} compact={compact} tilt="right">
          {`+ ${words}`}
        </HandNote>
      ))}
    </div>
  )
}

/** The hand's size: 16px when compact, 18px when not, and 16px below
 * 560px only when narrow. */
const HAND = {
  compact: 'text-hand-compact',
  narrow: 'text-hand-compact min-[560px]:text-hand',
  full: 'text-hand',
} as const

/** The yellow paper with a short phrase in marker, stuck at -2° (The Hand
 * Is Short Rule: one sentence, never a number to check). It keeps 2px off
 * each side, so the turned corners of a paper as wide as its row stay
 * inside it, and a frame never scrolls sideways (#351). */
export function HandNote({
  children,
  compact = false,
  tilt = 'left',
}: {
  children: string
  /** `narrow`: compact on a phone only. */
  compact?: boolean | 'narrow'
  /** -2°, or 1.5° the other way for a paper added under another. */
  tilt?: 'left' | 'right'
}) {
  const hand =
    compact === 'narrow' ? HAND.narrow : compact ? HAND.compact : HAND.full
  return (
    <p
      className={`${tilt === 'left' ? '-rotate-2' : 'rotate-[1.5deg]'} mx-0.5 max-w-[calc(100%-4px)] rounded-note bg-sticker-yellow px-xl pt-1.25 pb-2xs font-hand text-on-sticker ${hand}`}
    >
      {children}
    </p>
  )
}

// A shelf's own page (#1479): `/prateleiras/<slug>`, where "Ver todos" of
// a Hoje row leads. Every film the shelf keeps (up to 100), in her taste
// order (the Recomendação's), as a grid of posters that grows as it
// scrolls, as the Galeria's (#894): the next page comes when its end nears
// the screen, and "Mais filmes" at the foot asks for it by hand. The way
// back is Hoje, and the bar marks Hoje's tab.

/** The grid's columns, as its classes lay them out. */
const COLUMNS: GridColumns = [
  { from: 0, count: 3 },
  { from: 560, count: 4 },
]

/** A row of cards before it is measured: the 2:3 poster and its lines. */
const POSTER_ROW = 250

/** The pages read so far, as one. */
type ShelfScreenPage = {
  readonly title: string
  readonly total: number
  readonly films: ReadonlyArray<ShelfFilm>
  readonly next: number | null
}

const BACK = { href: '/', label: SHELF_PAGE.back }

export function ShelfScreen({
  page,
  more,
}: {
  page: ShelfScreenPage
  /** The next page; none, the grid holds what it has. */
  more?: MorePages
}) {
  const hasMore = page.next !== null && more !== undefined
  const auto = hasMore && !more.failed ? more.more : undefined
  return (
    <SocialPage
      title={page.title}
      lead={SHELF_PAGE.lead(page.total)}
      back={BACK}
    >
      <VirtualGrid
        items={page.films}
        keyOf={(film) => film.id}
        columns={COLUMNS}
        estimateRow={POSTER_ROW}
        onEnd={auto}
        label={SHELF_PAGE.grid(page.title)}
        ordered
        className="grid grid-cols-3 gap-x-3 gap-y-5 min-[560px]:grid-cols-4"
        renderItem={(film, i) => (
          <PosterCard
            href={filmPath(film.id)}
            film={{
              title: film.title,
              year: film.year,
              posterUrl: film.poster,
              predicted: film.predicted,
              confidence: film.confidence,
            }}
            priority={i < 6}
          />
        )}
      />
      {hasMore && (
        <LoadMore
          loading={more.loading}
          failed={more.failed}
          words={SHELF_PAGE.pages}
          onMore={more.more}
        />
      )}
    </SocialPage>
  )
}

/** While the first page comes: the title's bar and the cards' shape. */
export function ShelfSkeleton() {
  return (
    <SocialPage title={<SkeletonText width="45%" />} back={BACK} busy>
      <div className="grid grid-cols-3 gap-x-3 gap-y-5 min-[560px]:grid-cols-4">
        {[0, 1, 2, 3, 4, 5].map((n) => (
          <PosterCardSkeleton key={n} />
        ))}
      </div>
    </SocialPage>
  )
}

/** A shelf she has none of today: her Climas change with her Sessões. */
export function UnknownShelf() {
  const { unknown } = SHELF_PAGE
  return (
    <SocialPage title={unknown.title} back={BACK}>
      <EmptyState
        icon="film"
        title={unknown.title}
        action={
          <AppLink href="/" className={buttonClass({ variant: 'secondary' })}>
            {unknown.home}
          </AppLink>
        }
      >
        {unknown.lead}
      </EmptyState>
    </SocialPage>
  )
}
