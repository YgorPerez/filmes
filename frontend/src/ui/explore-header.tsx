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
import { posterChoices } from '@filmes/finder/poster-size'
import type { GallerySearch } from '@filmes/finder/filter-query'
import { GALLERY_PATH, galleryHref } from '#/content/gallery-search'
import { ARRIVALS_HREF, releasesHref } from '#/content/paths'
import { AppLink, Button } from './ds/button'
import { cx } from './ds/cx'
import { buttonClass, MENU_LABEL, MENU_ROW } from './ds/button-class'
import { fadeOf, useHiddenEdges } from './ds/hidden-edges'
import { Icon, InlineIcon } from './ds/icons'
import { Popover } from './ds/popover'
import { Segmented } from './ds/segmented'
import { choosePosterSize, usePosterRoom, usePosterSize } from './poster-grid'

// Explorar's header (#2715, spec #2709 D5 and D6): at most two rows over
// the results. The first is the search, the Filtros button with how many
// filters are on, Ordenar (#2942: the order and the size of the posters, in
// view whatever the chips do), and the quiet way to Dar notas and back; the
// second is
// one row of chips, in the order every client draws it (`EXPLORE_ROW`):
// the kind, the Destaques (Lançamentos, Chegou with a Casa that has
// Serviços, then the shelves), the quick filters and the chips of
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
      {/* The box is as tall as the buttons beside it (#2942). */}
      <div className="flex min-h-11 items-center gap-2 [&_[data-slot=input]]:min-h-control">
        {search}
      </div>
      {/* The chips stick to the top, on the canvas, so the posters pass
          under them. */}
      <div className="sticky top-0 z-[5] -mx-gutter border-b border-line bg-canvas px-gutter">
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
        className="flex items-start gap-2 overflow-x-auto py-2 [scrollbar-width:none] max-[559px]:-mx-gutter max-[559px]:px-gutter max-[559px]:[&>*]:shrink-0 min-[560px]:flex-wrap min-[560px]:overflow-visible"
      >
        {children}
      </div>
    </div>
  )
}

/** A group of chips in the row: one line on the phone; from 560px its
 * chips flow in the row's own lines. */
const GROUP = 'flex gap-2 min-[560px]:contents'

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
      className={buttonClass({
        size: 'seat',
        selected: on,
        className: 'shrink-0',
      })}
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
    <Button
      type="button"
      onClick={onOpen}
      size="seat"
      selected={on > 0}
      className="shrink-0"
    >
      {/* On the phone the search needs the room more. */}
      <Icon name="filter" size={18} className="max-[559px]:hidden" />
      {EXPLORE_WORDS.filters}
      {on > 0 && <span className="tabular-nums">· {on}</span>}
    </Button>
  )
}

type OrdersProps<S> = {
  /** The orders, the default one first. */
  choices: readonly ExploreChoice<S>[]
  hrefOf: (next: S) => string
  go?: (next: S) => void
}

/** Ordenar, beside Filtros (#2942): two arrows on the phone, the order on
 * beside them from 560px, on the velvet's tint when it is not the first. It
 * opens "Ordenar e exibir", the order and then the size of the posters. An
 * order closes it; a size leaves it open, to try another. */
export function DisplayButton<S>({ choices, hrefOf, go }: OrdersProps<S>) {
  const now = choices.find((choice) => choice.on) ?? choices[0]
  if (!now) return null
  return (
    <Popover
      label={EXPLORE_WORDS.displayNow(now.label)}
      title={EXPLORE_WORDS.display}
      align="end"
      triggerClassName={buttonClass({
        size: 'seat',
        selected: now !== choices[0],
        className: 'min-w-11 shrink-0 justify-center max-[559px]:px-0',
      })}
      trigger={
        <>
          <span aria-hidden="true" className="flex -space-x-1.5">
            <InlineIcon name="arrow" className="size-[18px] -rotate-90" />
            <InlineIcon name="arrow" className="size-[18px] rotate-90" />
          </span>
          <span className="max-[559px]:hidden">{now.label}</span>
        </>
      }
      popupClassName="w-64 p-1"
    >
      {(close) => (
        <>
          <Orders choices={choices} hrefOf={hrefOf} go={go} close={close} />
          <PosterSizes />
        </>
      )}
    </Popover>
  )
}

/** The orders of the menu, each a link to the list in that order. */
function Orders<S>({
  choices,
  hrefOf,
  go,
  close,
}: OrdersProps<S> & { close: () => void }) {
  return (
    <nav aria-label={EXPLORE_WORDS.sort} className="flex flex-col">
      <p aria-hidden="true" className={MENU_LABEL}>
        {EXPLORE_WORDS.sort}
      </p>
      {choices.map((choice) => (
        <AppLink
          key={choice.key}
          href={hrefOf(choice.next)}
          aria-current={choice.on ? 'true' : undefined}
          onClick={(event) => {
            if (event.metaKey || event.ctrlKey || event.shiftKey) return
            if (go) {
              event.preventDefault()
              go(choice.next)
            }
            close()
          }}
          className={cx(MENU_ROW, choice.on && 'font-bold text-brand-ink')}
        >
          <span className="flex-1">{choice.label}</span>
          {choice.on && <Icon name="check" size={16} />}
        </AppLink>
      ))}
    </nav>
  )
}

/** The size of the posters, each said by how many fit a line here. */
function PosterSizes() {
  const size = usePosterSize()
  const room = usePosterRoom()
  return (
    <div className="mt-1 border-t border-line px-2 pt-1 pb-2">
      <p aria-hidden="true" className={cx(MENU_LABEL, 'px-1')}>
        {EXPLORE_WORDS.perLine}
      </p>
      <Segmented
        label={EXPLORE_WORDS.perLine}
        options={posterChoices(room)}
        value={size}
        onChange={choosePosterSize}
      />
    </div>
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
