import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from 'react'
import { LoadMore } from './ds/load-more'
import { MoreButton, type MorePages, type MoreWords } from './more-button'
import { VirtualGrid, type GridColumns } from './ds/virtual-grid'

// A list of rows that grows as it scrolls (#895, map #887): the Feed, the
// Diário, the Perfil's Diário and the follow lists. Only the rows near the
// screen are drawn (`VirtualGrid` with one column); the next page comes
// when the end nears the screen, and the button at the foot asks for it by
// hand, then puts the focus on the first row it added. After a page that
// failed, scrolling waits for the button.

const ONE_COLUMN: GridColumns = [{ from: 0, count: 1 }]

/** What takes the focus in a row the button added. */
const FOCUSABLE = 'a[href], button, summary, input, [tabindex]'

export function PagedList<T>({
  items,
  keyOf,
  itemId,
  renderItem,
  label,
  className = 'flex flex-col',
  itemClassName,
  estimateRow,
  more,
  hasMore,
  words,
  Foot = MoreButton,
}: {
  items: ReadonlyArray<T>
  keyOf: (item: T) => string
  /** The row's id: a link lands there, and the focus finds it. */
  itemId: (item: T) => string
  /** What goes in the row's `<li>`. */
  renderItem: (item: T, index: number) => ReactNode
  label: string
  className?: string
  itemClassName?: string
  /** A row's height before it is measured, in px. */
  estimateRow: number
  /** The next page; none, the list holds what it has. */
  more?: MorePages
  /** Whether a page comes after the last one read. */
  hasMore: boolean
  words: MoreWords
  /** The foot that asks for the next page: the old world's button, or
   * the design system's (`ds/load-more.tsx`) on a screen that moved. */
  Foot?: ComponentType<{
    more: MorePages
    words: MoreWords
    onMore: () => void
  }>
}) {
  // The row the button's page starts at, and the last one focused, so a
  // page that scrolling brings later does not take the focus again.
  const [focusOn, setFocusOn] = useState<number | null>(null)
  const focused = useRef<number | null>(null)
  const idOf = useEffectEvent(itemId)
  useEffect(() => {
    if (focusOn === null || focused.current === focusOn) return
    const item = items[focusOn]
    if (item === undefined) return
    // The virtual grid draws the new rows a frame or two later: wait for
    // the row before taking the focus, for a while.
    let frame = 0
    const tries = { left: 60 }
    const attempt = () => {
      const target = document
        .getElementById(idOf(item))
        ?.querySelector<HTMLElement>(FOCUSABLE)
      if (target) {
        focused.current = focusOn
        target.focus()
      } else if (tries.left-- > 0) frame = requestAnimationFrame(attempt)
    }
    attempt()
    return () => cancelAnimationFrame(frame)
  }, [items, focusOn])
  const auto = more && hasMore && !more.failed ? more.more : undefined
  return (
    <>
      <VirtualGrid
        items={items}
        keyOf={keyOf}
        itemId={(_, item) => itemId(item)}
        renderItem={renderItem}
        columns={ONE_COLUMN}
        estimateRow={estimateRow}
        onEnd={auto}
        label={label}
        className={className}
        itemClassName={itemClassName}
      />
      {hasMore && more && (
        <Foot
          more={more}
          words={words}
          onMore={() => {
            setFocusOn(items.length)
            more.more()
          }}
        />
      )}
    </>
  )
}

/** The design system's foot (#993) for a `PagedList` of rows: the same
 * button, failure and retry, with row skeletons, since the rows are not
 * cards (#1237). */
export function LoadMoreFoot({
  more,
  words,
  onMore,
}: {
  more: MorePages
  words: MoreWords
  onMore: () => void
}) {
  return (
    <LoadMore
      loading={more.loading}
      failed={more.failed}
      words={words}
      onMore={onMore}
      skeletons={2}
      shape="rows"
    />
  )
}
