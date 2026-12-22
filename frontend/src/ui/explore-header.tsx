import { Fragment, useEffect, useState, type ReactNode } from 'react'
import {
  EXPLORE_ROW,
  highlightChoices,
  kindChoices,
  type ExploreChoice,
  type ExploreHighlight,
  type ExploreRowPart,
  type HighlightTarget,
} from '@filmes/finder/explore-chrome'
import { EXPLORE_WORDS } from '@filmes/finder/explore-words'
import type { GallerySearch } from '@filmes/finder/filter-query'
import { GALLERY_PATH, galleryHref } from '#/content/gallery-search'
import { ARRIVALS_HREF, releasesHref } from '#/content/paths'
import { AppLink } from './ds/button'
import { buttonClass } from './ds/button-class'
import { cx } from './ds/cx'
import { fadeOf, useHiddenEdges } from './ds/hidden-edges'
import { Icon } from './ds/icons'

// Explorar's header (#2715, spec #2709 D5 and D6): at most two rows over
// the results. The first is the search, the Filtros button with how many
// filters are on, and the quiet way to Dar notas and back; the second is
// one row of chips, in the order every client draws it (`EXPLORE_ROW`):
// the kind, the Destaques (Lançamentos, Chegou with a Casa that has
// Serviços, then the shelves), the quick filters, Ordenar and the chips of
// what is on. Lançamentos and Chegou show their lists under the same
// header. The page's name is for a screen reader: no big heading takes a
// row.

/** The two rows: `search` the first, `row` the chips of each part. */
export function ExploreHeader({
  search,
  row,
}: {
  search: ReactNode
  row: Partial<Record<ExploreRowPart, ReactNode>>
}) {
  return (
    <>
      <h1 className="sr-only">{EXPLORE_WORDS.title}</h1>
      <div className="flex min-h-11 items-center gap-2">{search}</div>
      {/* The chips stick to the top, on the canvas, so the posters pass
          under them. */}
      <div className="sticky top-0 z-[5] -mx-4 border-b border-line bg-canvas px-4">
        <ChipRow>
          {EXPLORE_ROW.map((part) => (
            <Fragment key={part}>{row[part]}</Fragment>
          ))}
        </ChipRow>
      </div>
    </>
  )
}

/** The row of chips. On the phone it is one row that scrolls sideways
 * (#1558); from 560px it wraps. The scroller is not positioned: a chip's
 * menu, absolute, takes the outer box as its containing block, so the
 * scroller never clips it. An edge that hides more chips fades (#1594), so
 * a chip cut there reads as more to scroll; while a menu is open the mask
 * comes off, since it would cut the menu too. */
function ChipRow({ children }: { children: ReactNode }) {
  const { ref, edges } = useHiddenEdges<HTMLDivElement>(true)
  const [menu, setMenu] = useState(false)
  useEffect(() => {
    const row = ref.current
    if (!row) return
    // `toggle` does not bubble: listen in the capture phase.
    const toggled = () => setMenu(row.querySelector('details[open]') !== null)
    row.addEventListener('toggle', toggled, true)
    return () => row.removeEventListener('toggle', toggled, true)
  }, [ref])
  return (
    <div className="relative">
      <div
        ref={ref}
        data-chip-row=""
        data-more={edges ?? undefined}
        style={menu ? undefined : fadeOf(edges)}
        className="flex items-start gap-2 overflow-x-auto py-2 [scrollbar-width:none] max-[559px]:-mx-4 max-[559px]:px-4 max-[559px]:[&>*]:shrink-0 min-[560px]:flex-wrap min-[560px]:overflow-visible"
      >
        {children}
      </div>
    </div>
  )
}

/** A group of chips in the row: one line on the phone; from 560px its
 * chips flow in the row's own lines. */
const GROUP = 'flex gap-2 min-[560px]:contents'

const CHIP =
  'inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-t-seat-top rounded-b-seat-bottom border-(length:--border-width-stroke) px-3 text-control-s no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink'

/** A chip that leads somewhere: on, on the velvet's tint with a check. */
export function ChipLink({
  href,
  on,
  go,
  children,
}: {
  href: string
  on: boolean
  /** Goes there in place; none, the link's own navigation. */
  go?: () => void
  children: ReactNode
}) {
  return (
    <AppLink
      href={href}
      aria-current={on ? 'page' : undefined}
      onClick={
        go &&
        ((event) => {
          if (event.metaKey || event.ctrlKey || event.shiftKey) return
          event.preventDefault()
          go()
        })
      }
      className={cx(
        CHIP,
        on
          ? 'border-brand bg-brand-tint font-bold text-fg'
          : 'border-line-strong bg-raised text-fg transition-colors duration-(--duration-state) hover:border-fg',
      )}
    >
      {on && <Icon name="check" size={16} />}
      {children}
    </AppLink>
  )
}

/** Todos, Filmes, Séries and Anime (#531, #2713) as chips: each the same
 * filters of its kind; `none`, where the list on is no kind's (a Destaque
 * of its own), each leads to the Galeria of that kind. */
export function KindChips({
  search = {},
  none = false,
  hrefOf = galleryHref,
  go,
}: {
  search?: GallerySearch
  none?: boolean
  hrefOf?: (next: GallerySearch) => string
  go?: (next: GallerySearch) => void
}) {
  return (
    <nav aria-label={EXPLORE_WORDS.kinds} className={GROUP}>
      {kindChoices(search).map((choice) => (
        <ChipLink
          key={choice.key}
          href={hrefOf(choice.next)}
          on={!none && choice.on}
          go={go && (() => go(choice.next))}
        >
          {choice.label}
        </ChipLink>
      ))}
    </nav>
  )
}

/** Where a Destaque of its own leads. */
const highlightHref = ({ destaque }: HighlightTarget) =>
  destaque === 'lancamentos'
    ? releasesHref({})
    : destaque === 'chegou'
      ? ARRIVALS_HREF
      : GALLERY_PATH

/** The Destaques (#658, #2715): Lançamentos and Chegou, the lists of their
 * own, then `children`, the Galeria's shelves. */
export function HighlightChips({
  current,
  arrivals,
  lists = true,
  children,
}: {
  current?: ExploreHighlight
  /** One of her Casas has Serviços (#1419). */
  arrivals: boolean
  /** Lançamentos and Chegou: none in Dar notas, which rates the
   * Catálogo. */
  lists?: boolean
  children?: ReactNode
}) {
  return (
    <nav aria-label={EXPLORE_WORDS.shelves} className={GROUP}>
      {(lists ? highlightChoices(current, { arrivals }) : []).map((choice) => (
        <ChipLink
          key={choice.key}
          href={highlightHref(choice.next)}
          on={choice.on}
        >
          {choice.label}
        </ChipLink>
      ))}
      {children}
    </nav>
  )
}

/** The Galeria's shelves as chips of the Destaques. */
export function ShelfChips<S>({
  choices,
  hrefOf,
  go,
}: {
  choices: ReadonlyArray<ExploreChoice<S> & { href?: string }>
  hrefOf: (next: S) => string
  go?: (next: S) => void
}) {
  return (
    <>
      {choices.map((choice) => (
        <ChipLink
          key={choice.key}
          href={choice.href ?? hrefOf(choice.next)}
          on={choice.on}
          go={go && (() => go(choice.next))}
        >
          {choice.label}
        </ChipLink>
      ))}
    </>
  )
}

/** "Filtros" with how many filters are on: opens the sheet. */
export function FiltersButton({
  on,
  onOpen,
}: {
  on: number
  onOpen: () => void
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cx(
        'inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-t-seat-top rounded-b-seat-bottom border-(length:--border-width-stroke) px-3 text-control-s focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink',
        on > 0
          ? 'border-brand bg-brand-tint font-bold text-fg'
          : 'border-line-strong bg-raised text-fg hover:border-fg',
      )}
    >
      <Icon name="filter" size={18} />
      {EXPLORE_WORDS.filters}
      {on > 0 && <span className="tabular-nums">· {on}</span>}
    </button>
  )
}

/** Explorar and Dar notas (#1803), one quiet link in the search row to the
 * other mode with the same search, filters and order; its words show from
 * 560px, the icon alone on the phone. */
export function ModeLink({
  to,
  href,
}: {
  /** The mode it leads to. */
  to: 'explore' | 'rate'
  href: string
}) {
  const words = to === 'rate' ? EXPLORE_WORDS.rate : EXPLORE_WORDS.backToExplore
  return (
    <AppLink
      href={href}
      aria-label={words}
      className={buttonClass({ variant: 'quiet', className: 'shrink-0' })}
    >
      <Icon name={to === 'rate' ? 'star' : 'explore'} size={18} />
      <span aria-hidden="true" className="max-[559px]:hidden">
        {words}
      </span>
    </AppLink>
  )
}
