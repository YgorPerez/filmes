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
import { FinderCardSkeleton } from './finder-card-skeleton'
import { holdPlace, takePlace } from './grid-place'
import { useLeftGrid, type LeftGrid } from './grid-return'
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
//
// The row with the focus stays on the page however far she scrolls (#4914), with the one before and the one after it:
// off the page, the focus would go to the page's start, and the next Tab to whatever is drawn. Between it and the rows
// near the screen, the first row past the hole has a margin as tall as the rows left out.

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

/** The row of `list` with the focus, and its neighbours, where Tab goes
 * next. */
function focusedRows(list: Element | null, last: number) {
  const focused = document.activeElement
  if (!focused || !list?.contains(focused)) return []
  const item = focused.closest('[data-index]')
  const row = Number(item?.getAttribute('data-index') ?? Number.NaN)
  return [row - 1, row, row + 1].filter((one) => one >= 0 && one <= last)
}

/** The rows near the screen and, when what is left of the list is short,
 * the rest of it: a phone's first page of posters is taller than the
 * screen and its overscan, and its undrawn rows stood as a blank gap above
 * "Mais filmes" (#931). */
const nearRows = (columns: number, range: Range): Array<number> => {
  const drawn = defaultRangeExtractor(range)
  const end = drawn.at(-1) ?? -1
  const last = range.count - 1
  if (end < 0 || (last - end) * columns > TAIL_ITEMS) return drawn
  for (let row = end + 1; row <= last; row++) drawn.push(row)
  return drawn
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
 * above it may have grown. First before the list is on the screen (#4914):
 * without the gaps, a list she comes back to is shorter for a frame, and the
 * page moves under her. */
function useListPlace(
  list: RefObject<HTMLElement | null>,
  was: LeftGrid | undefined,
) {
  const [place, setPlace] = useState({ top: was?.top ?? 0, gap: was?.gap ?? 0 })
  useLayoutEffect(() => {
    const element = list.current
    if (!element) return
    const measure = () => {
      const top = element.getBoundingClientRect().top + window.scrollY
      const gap = Number.parseFloat(getComputedStyle(element).rowGap) || 0
      setPlace((was) =>
        was.top === top && was.gap === gap ? was : { top, gap },
      )
    }
    measure()
    // A browser without the observer (a test's DOM) measures once.
    if (typeof ResizeObserver === 'undefined') return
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
  /** One extractor per column count: the virtualizer recomputes its rows
   * whenever the extractor changes, and new rows each render would never
   * settle. */
  private readonly extractors = new Map<
    number,
    (range: Range) => Array<number>
  >()
  private readonly list: RefObject<HTMLElement | null>
  private columns: number
  /** The grid as she left it, on the page she comes back to. */
  private readonly was: LeftGrid | undefined
  readonly virtualizer: Virtualizer<Window, HTMLLIElement>

  constructor(
    options: RowOptions,
    list: RefObject<HTMLElement | null>,
    was: LeftGrid | undefined,
  ) {
    this.list = list
    this.columns = options.columns
    this.was = was?.columns === options.columns ? was : undefined
    this.virtualizer = new Virtualizer<Window, HTMLLIElement>(
      this.optionsOf(options),
    )
  }

  private extractorFor(columns: number) {
    let extractor = this.extractors.get(columns)
    if (!extractor) {
      extractor = (range) => {
        const near = nearRows(columns, range)
        if (near.length === 0) return near
        const kept = focusedRows(this.list.current, range.count - 1)
        return [...new Set([...near, ...kept])].toSorted((a, b) => a - b)
      }
      this.extractors.set(columns, extractor)
    }
    return extractor
  }

  private optionsOf(
    options: RowOptions,
  ): VirtualizerOptions<Window, HTMLLIElement> {
    return {
      count: options.count,
      estimateSize: () => options.estimateRow,
      overscan: OVERSCAN,
      rangeExtractor: this.extractorFor(options.columns),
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
      initialOffset: () => this.was?.offset ?? window.scrollY,
      initialMeasurementsCache: this.was?.measured ?? [],
      // The window's size before the observer says it: without it the first
      // draw has no rows by the screen, and is the whole list (#4914).
      initialRect:
        typeof window === 'undefined'
          ? { width: 0, height: 0 }
          : { width: window.innerWidth, height: window.innerHeight },
      onChange: () => {
        for (const changed of this.listeners) changed()
      },
    }
  }

  /** The options of this render: how many rows, where the list is. */
  readonly update = (options: RowOptions) => {
    this.columns = options.columns
    this.virtualizer.setOptions(this.optionsOf(options))
  }

  /** The grid as it is; null before it knows where the page is. */
  readonly leave = (): LeftGrid | null => {
    const { scrollOffset, options } = this.virtualizer
    if (scrollOffset === null) return null
    return {
      offset: scrollOffset,
      top: options.scrollMargin,
      gap: options.gap,
      columns: this.columns,
      measured: this.virtualizer.takeSnapshot(),
    }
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
function useWindowRows(
  list: RefObject<HTMLElement | null>,
  options: RowOptions,
  { was, keep }: ReturnType<typeof useLeftGrid>,
) {
  const [store] = useState(() => new WindowRows(options, list, was))
  store.update(options)
  useLayoutEffect(() => {
    const unmount = store.virtualizer._didMount()
    return () => {
      keep(store.leave)
      unmount()
    }
  }, [store, keep])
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

/** Rows drawn one after the other, and the room of the rows left out between
 * them and the ones drawn before. */
type Run = { from: number; to: number; room: number }

/** The runs of `drawn`: one, or two while the focus is far from the screen. */
function runsOf(
  drawn: ReadonlyArray<VirtualItem>,
  count: number,
  gap: number,
): ReadonlyArray<Run> {
  const runs: Run[] = []
  let before: VirtualItem | undefined
  for (const row of drawn) {
    const run = runs.at(-1)
    const to = (row.index + 1) * count
    if (run && before && row.index === before.index + 1) run.to = to
    else
      runs.push({
        from: row.index * count,
        to,
        // The grid's own gap stands before the row too.
        room: before ? row.start - before.end - gap : 0,
      })
    before = row
  }
  return runs
}

/** Which items of `length` the grid `list` draws, in runs, between the
 * paddings that stand for the others. */
function useDrawnItems(
  list: RefObject<HTMLElement | null>,
  length: number,
  {
    columns,
    estimateRow,
    onEnd,
    label,
  }: Pick<
    VirtualGridProps<never>,
    'columns' | 'estimateRow' | 'onEnd' | 'label'
  >,
) {
  const hydrated = useHydrated()
  const count = useColumns(columns)
  const left = useLeftGrid(label)
  const place = useListPlace(list, left.was)
  const rows = Math.ceil(length / count)
  const {
    rows: read,
    measure,
    startOf,
  } = useWindowRows(
    list,
    {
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
    },
    left,
  )
  useHeldRow(list, count, startOf)
  const virtual = hydrated ? read : NO_ROWS
  const { drawn, seen } = virtual
  useEffect(() => {
    if (rows > 0 && seen >= rows - END_ROWS) onEnd?.()
  }, [seen, rows, onEnd])
  const first = drawn[0]
  const last = drawn.at(-1)
  const runs =
    drawn.length > 0
      ? runsOf(drawn, count, place.gap)
      : [{ from: 0, to: length, room: 0 }]
  const padding =
    first && last
      ? {
          paddingTop: first.start - place.top,
          paddingBottom: Math.max(virtual.total - (last.end - place.top), 0),
        }
      : undefined
  return {
    count,
    runs,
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
  const { count, runs, padding, isNear, measure } = useDrawnItems(
    list,
    items.length,
    { columns, estimateRow, onEnd, label },
  )
  const List = ordered ? 'ol' : 'ul'
  return (
    <List
      ref={list}
      aria-label={label}
      data-first={runs[0]?.from}
      className={className}
      style={padding}
    >
      {runs.flatMap(({ from, to, room }) =>
        items.slice(from, to).map((item, i) => {
          const index = from + i
          const row = Math.floor(index / count)
          return (
            <li
              key={keyOf(item)}
              id={itemId?.(index, item)}
              // Every item says its row: one that started a row before the
              // columns changed is still measured, as tall as its new row.
              data-index={row}
              ref={index % count === 0 ? measure : undefined}
              className={cx('min-w-0', itemClassName)}
              data-first={room > 0 && i === 0 ? from : undefined}
              style={room > 0 && i < count ? { marginTop: room } : undefined}
            >
              {renderItem(item, index, isNear(row))}
            </li>
          )
        }),
      )}
    </List>
  )
}

// The foot of a list that grows as it scrolls (#992): while the next page comes, the skeletons of what will land,
// cards or rows (no spinner, and the waiting words only for the screen reader, #1237); when it did not come, why; and
// the button that asks by hand (by keyboard, where scrolling did not, or after a page that did not come).

export interface LoadMoreWords {
  readonly more: string
  /** For the screen reader while the page comes. */
  readonly loading: string
  readonly failed: string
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
        <CardSkeletons
          count={skeletons}
          classOf={(i) => (i >= 3 ? 'max-[559px]:hidden' : undefined)}
        />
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
        {words.more}
      </Button>
    </div>
  )
}

/** The poster grid while its cards come. */
export function CardSkeletons({
  count,
  classOf,
}: {
  count: number
  classOf?: (index: number) => string | undefined
}) {
  return (
    <div className="poster-grid w-full">
      {Array.from({ length: count }, (_, i) => (
        <FinderCardSkeleton key={i} className={classOf?.(i)} />
      ))}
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
