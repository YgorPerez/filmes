import { useHydrated } from '@tanstack/react-router'
import {
  Virtualizer,
  defaultRangeExtractor,
  observeWindowOffset,
  observeWindowRect,
  windowScroll,
  type Range,
  type VirtualItem,
  type VirtualizerOptions,
} from '@tanstack/react-virtual'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from 'react'
import { cx } from './cx'
import { Button } from './button'
import { FinderCardSkeleton } from './finder-card'
import { holdPlace, takePlace } from './grid-place'
import { SkeletonText } from './skeleton'

// A long list in a grid that scrolls with the page (#894, map #887): only the rows near the screen are on the page,
// between two paddings that stand for the others, so a Galeria of a thousand posters scrolls like one of twenty. The
// list stays a `<ul>` of `<li>`, the CSS grid lays the row out, and `columns` tells the virtualizer how many fit a
// row at each width (the same breakpoints as the classes). A list of one column is a plain list. When a row near the
// end comes on screen, `onEnd` is called, where the infinite query fetches the next page. On screen, not merely
// drawn: the rows drawn past the screen asking for more would load a page whose rows nobody sees, and the undrawn
// ones stood as a blank gap above the button that asks for more (#931). Before the script is on, every item is on the
// page, as the server drew it.
//
// The virtualizer is TanStack Virtual's core, read through a store (`WindowRows`): its React hook hands out an
// instance whose methods answer differently from render to render, which the React Compiler cannot memoize, while the
// store's snapshot is a new object whenever the rows change.

/** The columns of a row from a viewport width on, the narrowest first. */
export type GridColumns = ReadonlyArray<{
  readonly from: number
  readonly count: number
}>

/** How many rows past the screen stay drawn, each way. */
const OVERSCAN = 3

/** The rows from the end that, on screen, ask for more. */
const END_ROWS = 2

/** The items past the drawn rows that are drawn too: up to a page of the
 * longest list (the follow lists' 50), so the rows of the page just loaded
 * are on the page and the button under the list follows its last row. */
const TAIL_ITEMS = 50

/** The rows near the screen and, when what is left of the list is short,
 * the rest of it: a phone's first page of posters is taller than the
 * screen and its overscan, and its undrawn rows stood as a blank gap above
 * "Mais filmes" (#931). */
const rowsToDraw =
  (columns: number) =>
  (range: Range): Array<number> => {
    const drawn = defaultRangeExtractor(range)
    const end = drawn.at(-1) ?? -1
    const last = range.count - 1
    if (end < 0 || (last - end) * columns > TAIL_ITEMS) return drawn
    for (let row = end + 1; row <= last; row++) drawn.push(row)
    return drawn
  }

/** One extractor per column count: the virtualizer recomputes its rows
 * whenever the extractor changes, and new rows each render would never
 * settle. */
const EXTRACTORS = new Map<number, (range: Range) => Array<number>>()
function extractorFor(columns: number) {
  let extractor = EXTRACTORS.get(columns)
  if (!extractor) {
    extractor = rowsToDraw(columns)
    EXTRACTORS.set(columns, extractor)
  }
  return extractor
}

function columnsAt(columns: GridColumns, width: number) {
  let count = columns[0]?.count ?? 1
  for (const step of columns) if (width >= step.from) count = step.count
  return count
}

const subscribeResize = (changed: () => void) => {
  window.addEventListener('resize', changed)
  return () => window.removeEventListener('resize', changed)
}

/** The columns at the window's width; the narrowest on the server. */
function useColumns(columns: GridColumns) {
  return useSyncExternalStore(
    subscribeResize,
    () => columnsAt(columns, window.innerWidth),
    () => columns[0]?.count ?? 1,
  )
}

/** Where the list starts on the page and the gap between its rows,
 * measured again whenever the page's size or the list's changes: what is
 * above it may have grown. */
function useListPlace(list: RefObject<HTMLElement | null>) {
  const [place, setPlace] = useState({ top: 0, gap: 0 })
  useEffect(() => {
    const element = list.current
    if (!element) return
    const measure = () => {
      const top = element.getBoundingClientRect().top + window.scrollY
      const gap = Number.parseFloat(getComputedStyle(element).rowGap) || 0
      setPlace((was) =>
        was.top === top && was.gap === gap ? was : { top, gap },
      )
    }
    // A browser without the observer (a test's DOM) measures once.
    if (typeof ResizeObserver === 'undefined') return measure()
    // Measured in the next frame, not in the observer's callback: a new
    // place resizes the list, and resizing inside the callback is the
    // browser's "ResizeObserver loop" error.
    let frame = 0
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(measure)
    })
    observer.observe(document.body)
    observer.observe(element)
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
    }
  }, [list])
  return place
}

/** What the grid draws: the rows near the screen, the whole height, and
 * the first and the last row on screen (-1 for none). */
type Rows = {
  readonly drawn: ReadonlyArray<VirtualItem>
  readonly total: number
  readonly top: number
  readonly seen: number
}

const NO_ROWS: Rows = { drawn: [], total: 0, top: -1, seen: -1 }

type RowOptions = {
  readonly count: number
  readonly estimateRow: number
  readonly scrollMargin: number
  readonly gap: number
  readonly columns: number
  readonly enabled: boolean
}

/** TanStack Virtual's virtualizer over the window, as a store. */
class WindowRows {
  private readonly listeners = new Set<() => void>()
  private rows: Rows = NO_ROWS
  readonly virtualizer: Virtualizer<Window, HTMLLIElement>

  constructor(options: RowOptions) {
    this.virtualizer = new Virtualizer<Window, HTMLLIElement>(
      this.optionsOf(options),
    )
  }

  private optionsOf(
    options: RowOptions,
  ): VirtualizerOptions<Window, HTMLLIElement> {
    return {
      count: options.count,
      estimateSize: () => options.estimateRow,
      overscan: OVERSCAN,
      rangeExtractor: extractorFor(options.columns),
      // Rows measured in the next frame: a row that grows inside the
      // observer's callback is the browser's "ResizeObserver loop" error.
      useAnimationFrameWithResizeObserver: true,
      scrollMargin: options.scrollMargin,
      gap: options.gap,
      enabled: options.enabled,
      // A row's place is its index: a new width puts other items in it.
      getItemKey: (row: number) => `${options.columns}:${row}`,
      getScrollElement: () => window,
      observeElementRect: observeWindowRect,
      observeElementOffset: observeWindowOffset,
      scrollToFn: windowScroll,
      initialOffset: () => window.scrollY,
      onChange: () => {
        for (const changed of this.listeners) changed()
      },
    }
  }

  /** The options of this render: how many rows, where the list is. */
  readonly update = (options: RowOptions) => {
    this.virtualizer.setOptions(this.optionsOf(options))
  }

  readonly subscribe = (changed: () => void) => {
    this.listeners.add(changed)
    return () => {
      this.listeners.delete(changed)
    }
  }

  /** The rows now; the same object while they are the same. */
  readonly read = (): Rows => {
    const drawn = this.virtualizer.getVirtualItems()
    const total = this.virtualizer.getTotalSize()
    const top = this.virtualizer.range?.startIndex ?? -1
    const seen = this.virtualizer.range?.endIndex ?? -1
    if (
      drawn !== this.rows.drawn ||
      total !== this.rows.total ||
      top !== this.rows.top ||
      seen !== this.rows.seen
    )
      this.rows = { drawn, total, top, seen }
    return this.rows
  }
}

const serverRows = () => NO_ROWS

/** The rows of the grid near the screen, and the ref that measures a
 * row's first item. */
function useWindowRows(options: RowOptions) {
  const [store] = useState(() => new WindowRows(options))
  store.update(options)
  useLayoutEffect(() => store.virtualizer._didMount(), [store])
  useLayoutEffect(() => store.virtualizer._willUpdate())
  const rows = useSyncExternalStore(store.subscribe, store.read, serverRows)
  /** Where a row starts on the page, measured or estimated. */
  const startOf = useCallback(
    (row: number) => store.virtualizer.measurementsCache[row]?.start,
    [store],
  )
  return { rows, startOf, measure: store.virtualizer.measureElement }
}

/** Another number of columns puts her item in another row (#2942): goes to
 * where that row is expected, then holds it as the rows over it are drawn. */
function useHeldRow(
  list: RefObject<HTMLElement | null>,
  count: number,
  startOf: (row: number) => number | undefined,
) {
  useLayoutEffect(() => {
    const place = takePlace(list.current)
    if (!place) return
    const row = Math.floor(place.index / count)
    const start = startOf(row)
    if (start !== undefined) window.scrollTo(0, start - place.top)
    holdPlace(
      () => list.current?.querySelector(`[data-index="${row}"]`),
      place.top,
    )
  }, [list, count, startOf])
}

type VirtualGridProps<T> = {
  items: ReadonlyArray<T>
  keyOf: (item: T) => string
  /** What goes in the item's `<li>`; `near`, when its row is by the screen:
   * more are drawn, up to the whole tail, than are worth reading for. */
  renderItem: (item: T, index: number, near: boolean) => ReactNode
  columns: GridColumns
  /** A row's height before it is measured, in px. */
  estimateRow: number | (() => number)
  /** A row near the end is on screen: the place to fetch the next page. */
  onEnd?: () => void
  label: string
  /** The `<ul>`'s classes: the grid, its columns and gaps. */
  className: string
  itemClassName?: string
  /** The `<li>`'s id, by index and item. */
  itemId?: (index: number, item: T) => string
  /** An `<ol>`: the order of the items is what the list says. */
  ordered?: boolean
}

/** Whether a row is on the screen or a few rows from it. */
const nearTo =
  ({ top, seen }: Rows) =>
  (row: number) =>
    top >= 0 && row >= top - OVERSCAN && row <= seen + OVERSCAN

/** Which items of `length` the grid `list` draws, from `from` up to `to`,
 * between the paddings that stand for the others. */
function useDrawnItems(
  list: RefObject<HTMLElement | null>,
  length: number,
  {
    columns,
    estimateRow,
    onEnd,
  }: Pick<VirtualGridProps<never>, 'columns' | 'estimateRow' | 'onEnd'>,
) {
  const hydrated = useHydrated()
  const count = useColumns(columns)
  const place = useListPlace(list)
  const rows = Math.ceil(length / count)
  const {
    rows: read,
    measure,
    startOf,
  } = useWindowRows({
    count: rows,
    // On the server no row is measured, nor estimated.
    estimateRow:
      typeof estimateRow === 'number'
        ? estimateRow
        : hydrated
          ? estimateRow()
          : 0,
    scrollMargin: place.top,
    gap: place.gap,
    columns: count,
    enabled: hydrated,
  })
  useHeldRow(list, count, startOf)
  const virtual = hydrated ? read : NO_ROWS
  const { drawn, seen } = virtual
  useEffect(() => {
    if (rows > 0 && seen >= rows - END_ROWS) onEnd?.()
  }, [seen, rows, onEnd])
  const first = drawn[0]
  const last = drawn.at(-1)
  const [from, to] =
    first && last
      ? [first.index * count, (last.index + 1) * count]
      : [0, length]
  const padding =
    first && last
      ? {
          paddingTop: first.start - place.top,
          paddingBottom: Math.max(virtual.total - (last.end - place.top), 0),
        }
      : undefined
  return {
    count,
    from,
    to,
    padding,
    isNear: nearTo(virtual),
    measure: hydrated ? measure : undefined,
  }
}

export function VirtualGrid<T>({
  items,
  keyOf,
  renderItem,
  columns,
  estimateRow,
  onEnd,
  label,
  className,
  itemClassName,
  itemId,
  ordered = false,
}: VirtualGridProps<T>) {
  const list = useRef<HTMLUListElement & HTMLOListElement>(null)
  const { count, from, to, padding, isNear, measure } = useDrawnItems(
    list,
    items.length,
    { columns, estimateRow, onEnd },
  )
  const List = ordered ? 'ol' : 'ul'
  return (
    <List
      ref={list}
      aria-label={label}
      data-first={from}
      className={className}
      style={padding}
    >
      {items.slice(from, to).map((item, i) => {
        const index = from + i
        const rowStart = index % count === 0
        return (
          <li
            key={keyOf(item)}
            id={itemId?.(index, item)}
            // Every item says its row: one that started a row before the
            // columns changed is still measured, as tall as its new row.
            data-index={Math.floor(index / count)}
            ref={rowStart ? measure : undefined}
            className={cx('min-w-0', itemClassName)}
          >
            {renderItem(item, index, isNear(Math.floor(index / count)))}
          </li>
        )
      })}
    </List>
  )
}

/** How far from the screen the end calls the next page: a few lines of posters, so scrolling seldom meets it. */
const AHEAD = '1600px'

/** Calls `ask` when the element the ref is on is near the screen. */
export function useNearEnd(ask: (() => void) | undefined) {
  const [end, setEnd] = useState<Element | null>(null)
  useEffect(() => {
    if (!end || !ask) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) ask()
      },
      { rootMargin: `${AHEAD} 0px` },
    )
    observer.observe(end)
    return () => observer.disconnect()
  }, [end, ask])
  return setEnd
}

// The foot of a list that grows as it scrolls (#992): while the next page comes, the skeletons of what will land,
// cards or rows (no spinner, and the waiting words only for the screen reader, #1237); when it did not come, why, and
// the way to ask again; otherwise the button that asks by hand (by keyboard, or where scrolling did not).

export interface LoadMoreWords {
  readonly more: string
  /** For the screen reader while the page comes. */
  readonly loading: string
  readonly failed: string
  readonly retry: string
}

export function LoadMore({
  loading,
  failed,
  words,
  onMore,
  skeletons = 3,
  shape = 'cards',
}: {
  loading: boolean
  failed: boolean
  words: LoadMoreWords
  onMore: () => void
  /** How many skeletons stand for the coming page; 0, none. */
  skeletons?: number
  /** Cards in a poster grid, or rows of a list. */
  shape?: 'cards' | 'rows'
}) {
  const stuck = failed && !loading
  return (
    <div className="flex flex-col items-center gap-3 font-ui">
      {loading && skeletons > 0 && shape === 'rows' && (
        <div className="flex w-full flex-col">
          {Array.from({ length: skeletons }, (_, i) => (
            <RowSkeleton key={i} />
          ))}
        </div>
      )}
      {loading && skeletons > 0 && shape === 'cards' && (
        <div className="poster-grid w-full">
          {Array.from({ length: skeletons }, (_, i) => (
            <FinderCardSkeleton
              key={i}
              className={i >= 3 ? 'max-[559px]:hidden' : undefined}
            />
          ))}
        </div>
      )}
      {loading && (
        <p role="status" className="sr-only">
          {words.loading}
        </p>
      )}
      {stuck && (
        <p role="status" className="text-caption text-fg-2">
          {words.failed}
        </p>
      )}
      <Button
        variant="secondary"
        aria-disabled={loading}
        onClick={() => {
          if (!loading) onMore()
        }}
      >
        {stuck ? words.retry : words.more}
      </Button>
    </div>
  )
}

/** A row of a people or feed list while it comes: a name and a line. */
function RowSkeleton() {
  return (
    <div aria-hidden="true" className="py-2.5">
      <SkeletonText width="45%" className="text-title-s" />
      <SkeletonText width="70%" className="text-caption" />
    </div>
  )
}
