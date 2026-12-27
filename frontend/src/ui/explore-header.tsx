import {
  Fragment,
  use,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react'
import {
  EXPLORE_ROW,
  highlightChoices,
  kindChoices,
  type ExploreChoice,
  type ExploreHighlight,
  type ExploreRowPart,
  type HighlightTarget,
} from '@filmes/finder/explore-chrome'
import { useRouter } from '@tanstack/react-router'
import { EXPLORE_WORDS } from '@filmes/finder/explore-words'
import {
  kindRow,
  kindStateOf,
  type KindFields,
} from '@filmes/finder/kind-choices'
import { stateWord, type TriState } from '@filmes/finder/filter-cycle'
import { posterChoices } from '@filmes/finder/poster-size'
import type { GallerySearch } from '@filmes/finder/filter-query'
import { GALLERY_PATH, galleryHref } from '#/content/gallery-search'
import { kindSearch } from '#/content/kinds-address'
import { ARRIVALS_HREF, releasesHref } from '#/content/paths'
import { AppLink, Button } from './ds/button'
import { cx } from './ds/cx'
import { plainClick } from './plain-click'
import { GridRate, useRateKept } from './grid-rate'
import { buttonClass, MENU_LABEL, MENU_ROW } from './ds/button-class'
import { fadeOf, useHiddenEdges } from './ds/hidden-edges'
import { Icon, InlineIcon } from './ds/icons'
import { Popover } from './ds/popover'
import { Segmented } from './ds/segmented'
import { choosePosterSize, usePosterRoom, usePosterSize } from './poster-grid'

// Explorar's header (#2715, spec #2709 D5 and D6): at most two rows over
// the results. The first is the search, the Filtros button with how many
// filters are on, and Ordenar (#2942: the order and the size of the posters,
// in view whatever the chips do); the second is Dar notas (#2970), lit while
// it is on (#3174), and one row of chips, in the order every client draws it
// (`EXPLORE_ROW`):
// the kind, the Destaques (Lançamentos, Chegou with a Casa that has
// Serviços, then the shelves), the quick filters and the chips of
// what is on. Every Destaque keeps every button of it, in its place
// (#2970): Lançamentos and Chegou show their lists under the same header. The page's name is for a screen reader: no big heading takes a
// row.

/** The two rows: `search` the first, `row` the chips of each part, after
 * `rate`, Dar notas (none for a visitor). */
export function ExploreHeader({
  search,
  rate,
  row,
}: {
  search: ReactNode
  rate?: ReactNode
  row: Partial<Record<ExploreRowPart, ReactNode>>
}) {
  return (
    <>
      <h1 className="sr-only">{EXPLORE_WORDS.title}</h1>
      <FilterRows search={search} rate={rate} row={row} />
    </>
  )
}

/** The two rows alone, for a page with a title of its own (#3817). */
export function FilterRows({
  search,
  rate,
  row,
  inSheet = false,
}: Parameters<typeof ExploreHeader>[0] & {
  /** Over a sheet, whose colour is another. */
  inSheet?: boolean
}) {
  return (
    <>
      {/* The box is as tall as the buttons beside it (#2942). */}
      <div className="flex min-h-11 items-center gap-2 [&_[data-slot=input]]:min-h-control">
        {search}
      </div>
      {/* The chips stick to the top, on the canvas, so the posters pass
          under them, or under the bar that is there, so Dar notas is there wherever she is in the list. */}
      <div
        className={cx(
          'sticky top-(--page-top,0px) z-5 -mx-gutter border-b border-line px-gutter',
          inSheet ? 'bg-raised' : 'bg-canvas',
        )}
      >
        <ChipRow lead={rate}>
          {EXPLORE_ROW.map((part) => (
            <Fragment key={part}>{row[part]}</Fragment>
          ))}
        </ChipRow>
      </div>
    </>
  )
}

/** How wide the fade of an edge that hides chips is: the picked chip stands
 * clear of it. */
const FADE = 12

/** The chips that are on: a kind or a Destaque (a link), then a quick
 * filter with a value. */
const PICKED = '[aria-current], [data-on]'

/** Keeps the chip she picked whole in the row (#2970): on coming in, the
 * Destaque or the kind that is on or excluded; then each one that turns on,
 * whether she taps it half out of sight or its words grow. Her own scroll
 * stays, also the one from before the page hydrated: a row that jumped back
 * under her finger lost the tap (#3068). */
function usePickedInSight(ref: RefObject<HTMLDivElement | null>) {
  const router = useRouter({ warn: false })
  const before = useRef<Set<string> | null>(null)
  const latest = useRef<HTMLElement | null>(null)
  // Before `useHiddenEdges` scrolls the row: what moved it so far was her.
  useLayoutEffect(() => {
    const row = ref.current
    if (!row) return
    const on = [...row.querySelectorAll<HTMLElement>(PICKED)].filter(
      (chip) => chip.offsetWidth > 0,
    )
    const was = before.current
    before.current = new Set(on.map((chip) => chip.textContent))
    const picked = was
      ? on.find((chip) => !was.has(chip.textContent))
      : on.findLast((chip) => chip.matches('[aria-current="page"], a[data-on]'))
    if (!picked || (!was && row.scrollLeft > 0)) return
    latest.current = picked
    bringWhole(row, picked)
  })
  // Once the new address rendered, the router puts back what she had
  // scrolled, this row too: the chip comes whole again after it.
  useEffect(
    () =>
      router?.subscribe('onRendered', () => {
        if (ref.current && latest.current?.isConnected)
          bringWhole(ref.current, latest.current)
        latest.current = null
      }),
    [router, ref],
  )
}

/** Scrolls `row` just enough for the chip of `picked` to be whole. */
function bringWhole(row: HTMLElement, picked: HTMLElement) {
  const chip = (picked.closest('a, button') ?? picked).getBoundingClientRect()
  const room = row.getBoundingClientRect()
  const past = chip.right + FADE - room.right
  const short = chip.left - FADE - room.left
  // The start wins where the chip is wider than the row.
  if (short < 0) row.scrollLeft += short
  else if (past > 0) row.scrollLeft += Math.min(past, short)
}

/** The row of chips. On the phone it is one row that scrolls sideways
 * (#1558); from 560px it has no box, and its chips wrap after `lead`, Dar
 * notas (#2970), which on the phone stays in place while they scroll. The scroller is not positioned: a
 * chip's menu, absolute, takes the outer box as its containing block, so the
 * scroller never clips it. An edge that hides more chips fades (#1594), so
 * a chip cut there reads as more to scroll; while a menu is open the mask
 * comes off, since it would cut the menu too. */
function ChipRow({ lead, children }: { lead: ReactNode; children: ReactNode }) {
  const { ref, edges } = useHiddenEdges<HTMLDivElement>(true)
  usePickedInSight(ref)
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
    <div className="relative flex items-start gap-1 min-[560px]:flex-wrap min-[560px]:gap-2 min-[560px]:py-2">
      {lead && (
        <div className="shrink-0 empty:hidden max-[559px]:py-2">{lead}</div>
      )}
      <div
        ref={ref}
        data-chip-row=""
        data-more={edges ?? undefined}
        style={menu ? undefined : fadeOf(edges, `${FADE}px`)}
        className={cx(
          'flex min-w-0 flex-1 items-start gap-2 overflow-x-auto py-2 [scrollbar-width:none] max-[559px]:-mr-gutter max-[559px]:pr-gutter max-[559px]:[&>*]:shrink-0 min-[560px]:contents',
          // The room of a chip's focus ring, which the row would cut.
          lead
            ? 'max-[559px]:pl-1'
            : 'max-[559px]:-ml-gutter max-[559px]:pl-gutter',
        )}
      >
        {children}
      </div>
    </div>
  )
}

/** A group of chips in the row: one line on the phone; from 560px its
 * chips flow in the row's own lines. */
const GROUP = 'flex gap-2 min-[560px]:contents'

/** A chip that leads somewhere: on, on the velvet's tint with a check. One
 * of the cycle has a `state`, which it says after its name; excluded, it is
 * the taken seat, struck through (`TriChip`). It keeps Dar notas on, but for the
 * chip of Dar notas itself (`icon`). */
export function ChipLink({
  href,
  on,
  state,
  current = 'page',
  icon,
  go,
  children,
}: {
  href: string
  on: boolean
  /** Dar notas' own: before its words while it is off. */
  icon?: ReactNode
  /** How it says it is on. The row opens at a `page` (a kind, a Destaque),
   * never at a filter (`true`), which would hide the kinds. */
  current?: 'page' | 'true'
  state?: TriState | undefined
  /** Goes there in place; none, the link's own navigation. */
  go?: () => void
  children: ReactNode
}) {
  const excluded = state === 'exclude'
  const kept = useRateKept()
  return (
    <AppLink
      href={icon ? href : kept(href)}
      aria-current={on ? current : undefined}
      data-on={excluded || undefined}
      onClick={
        go &&
        ((event) => {
          if (!plainClick(event)) return
          event.preventDefault()
          go()
        })
      }
      className={buttonClass({
        size: 'seat',
        selected: on,
        excluded,
        // `relative` keeps the hidden word of the state inside the row's own
        // scroll: out of it, the page grows wider than the phone.
        className: 'relative shrink-0',
      })}
    >
      {on ? <Icon name="check" size={16} /> : icon}
      {excluded && <Icon name="exclude" size={16} />}
      <span className={cx(excluded && 'line-through decoration-2')}>
        {children}
      </span>
      {state && <span className="sr-only">{stateWord(state)}</span>}
    </AppLink>
  )
}

/** Filmes, Séries and Anime (#3172) as chips: a tap includes the kind, the
 * next excludes it, the third takes it off, and they combine; `none`, where
 * the list on is no kind's (a Destaque of its own), each leads to the
 * Galeria of that kind. */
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
      {kindChoices(search, none ? {} : undefined).map((choice) => (
        <ChipLink
          key={choice.key}
          href={hrefOf(choice.next)}
          on={choice.on}
          state={choice.state}
          go={go && (() => go(choice.next))}
        >
          {choice.label}
        </ChipLink>
      ))}
    </nav>
  )
}

/** The kinds over a list of its own (#4084), kept in its address: the same
 * three taps, each leading to the list with the kinds it says. */
export function ListKindChips<S extends KindFields>({
  search,
  hrefOf,
  go,
}: {
  search: S
  hrefOf: (next: S) => string
  go?: (next: S) => void
}) {
  return (
    <nav aria-label={EXPLORE_WORDS.kinds} className={GROUP}>
      <ShelfChips
        choices={kindRow(kindStateOf(search)).map((choice) => ({
          ...choice,
          next: kindSearch(choice.next)(search),
        }))}
        hrefOf={hrefOf}
        go={go}
      />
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
  /** Lançamentos and Chegou: none while she rates for another Pessoa. */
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
          state={choice.state}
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
export function DisplayButton<S>({
  choices,
  hrefOf,
  go,
  sizes = true,
}: OrdersProps<S> & {
  /** Off for a list with no grid of posters (Chegou). */
  sizes?: boolean
}) {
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
          {sizes && <PosterSizes />}
        </>
      )}
    </Popover>
  )
}

/** Ordenar over a list with one order of its own (#2970): it says which. */
export function OwnOrder({
  order,
  href,
  sizes,
}: {
  order: string
  /** The list's own address. */
  href: string
  sizes?: boolean
}) {
  return (
    <DisplayButton
      choices={[{ key: 'own', label: order, on: true, next: href }]}
      hrefOf={(next) => next}
      sizes={sizes}
    />
  )
}

/** The orders of the menu, each a link to the list in that order. */
function Orders<S>({
  choices,
  hrefOf,
  go,
  close,
}: OrdersProps<S> & { close: () => void }) {
  const kept = useRateKept()
  return (
    <nav aria-label={EXPLORE_WORDS.sort} className="flex flex-col">
      <p aria-hidden="true" className={MENU_LABEL}>
        {EXPLORE_WORDS.sort}
      </p>
      {choices.map((choice) => (
        <AppLink
          key={choice.key}
          href={kept(hrefOf(choice.next))}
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

/** Dar notas, first in the chip row (#2970): the star in the velvet of her
 * own Notas, and the look of a filter while it is on (#3174). */
export const STAR = <Icon name="star" size={18} className="text-brand-ink" />

/** Dar notas as a link to its other state. */
export function RateLink({
  href,
  on = false,
  go,
}: {
  href: string
  on?: boolean
  go?: () => void
}) {
  return (
    <ChipLink href={href} on={on} current="true" icon={STAR} go={go}>
      {EXPLORE_WORDS.rate}
    </ChipLink>
  )
}

/** Dar notas over the list on the screen (#3174); none for a visitor. */
export function GridRateLink() {
  const rate = use(GridRate)
  return rate && <RateLink href={rate.href} on={rate.on} go={rate.toggle} />
}
