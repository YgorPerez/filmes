import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native'
import type { ScrollNode } from './native-refs'

type Measured = {
  measureInWindow(
    callback: (x: number, y: number, width: number, height: number) => void,
  ): void
}

/** What takes the TV's focus. */
type Focusable = { requestTVFocus(): void }

type Span = { y: number; height: number }

/** What stays clear between a focused piece and the page's edge. */
export const EDGE = 24

/** Where a page at `offset` scrolls for `item` to stand in the middle of
 * `view`; none while the whole of it shows, `room` clear of the edges. Both
 * are in the window. */
export function bringOffset(
  offset: number,
  view: Span,
  item: Span,
  room = EDGE,
) {
  const top = item.y - view.y
  // Nothing is above a page's top: a piece there needs no room over it.
  const over = Math.min(room, offset)
  // The pixel is what Android rounds.
  if (top >= over - 1 && top + item.height + room <= view.height + 1) return
  return Math.max(0, offset + top - (view.height - item.height) / 2)
}

/** Tells where `target` and the scroll are in the window, and how far down the
 * page is. The offset comes from the same layout as the two: the last scroll
 * event is late when Android scrolls to a new focus by itself (#3202). */
function measure(
  view: ScrollNode,
  target: Measured,
  say: (item: Span, view: Span, offset: number) => void,
) {
  target.measureInWindow((_x, y, _width, height) =>
    view.getNativeScrollRef()?.measureInWindow((_left, top, _across, tall) =>
      view.getInnerViewRef()?.measureInWindow((_start, start) => {
        say({ y, height }, { y: top, height: tall }, top - start)
      }),
    ),
  )
}

/** The scroll of one page of hers (#2755): each route keeps its own, so Back
 * finds the page where she left it. */
export function pageFrame() {
  let node: ScrollNode | null = null
  let last: ScrollNode | null = null
  let offset = 0
  let rested: Focusable | undefined
  const watchers = new Set<(offset: number) => void>()
  const open = new Map<number, () => void>()
  return {
    /** What is open over the page takes Back until the cleanup; of two, the
     * one drawn later, by `order` (#3202). */
    closes: (order: number, close: () => void) => {
      open.set(order, close)
      return () => {
        open.delete(order)
      }
    },
    /** Closes the innermost thing open over the page, and says whether there
     * was one. */
    back: () => {
      const close = open.get(Math.max(...open.keys()))
      close?.()
      return !!close
    },
    /** `from`: where a page that comes back opens. No scroll event tells it
     * (#3327). */
    attach: (next: ScrollNode | null, from = 0) => {
      node = next
      // Another screen of the same page starts at its top. The same one,
      // back from under another page, is where she left it.
      if (next && next !== last) offset = from
      if (next) last = next
    },
    scrolled: (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      offset = event.nativeEvent.contentOffset.y
      for (const watcher of watchers) watcher(offset)
    },
    /** Tells `watcher` where the page is as it scrolls, until the cleanup. */
    watch: (watcher: (offset: number) => void) => {
      watchers.add(watcher)
      return () => {
        watchers.delete(watcher)
      }
    },
    /** The remote is on `piece`, which the menu gives it back to (#3327). */
    rest: (piece: Focusable) => {
      rested = piece
    },
    /** Puts the remote where it was on the page, and says whether it was. */
    land: () => {
      rested?.requestTVFocus()
      return !!rested
    },
    /** Brings a part of the page just under its top, clear of `over`, what
     * stays there. */
    reveal: (target: Measured, over = 0) => {
      const view = node
      if (!view) return
      measure(view, target, (item, { y }, at) => {
        view.scrollTo({ y: Math.max(0, at + item.y - y - over - 12) })
      })
    },
    /** Scrolls to what `next` says of the offset and of where a part of the
     * page starts in it. */
    keep: (target: Measured, next: (offset: number, top: number) => number) => {
      const view = node
      if (!view) return
      measure(view, target, (item, { y }, at) => {
        const to = next(at, at + item.y - y)
        if (to !== at) view.scrollTo({ y: to, animated: false })
      })
    },
    /** Goes back up to `y` when the page is past it, and says so. */
    upTo: (y: number) => {
      if (offset < y) return false
      node?.scrollTo({ y, animated: false })
      return true
    },
    top: () => {
      node?.scrollTo({ y: 0 })
    },
    /** Shows a part of the page she cannot see; leaves the page alone when
     * she can. */
    bring: (target: Measured, room?: number) => {
      const view = node
      if (!view) return
      measure(view, target, (item, shown, at) => {
        const y = bringOffset(at, shown, item, room)
        if (y !== undefined) view.scrollTo({ y, animated: false })
      })
    },
    end: () => {
      node?.scrollToEnd()
    },
  }
}

export type PageFrame = ReturnType<typeof pageFrame>

let shown: PageFrame | undefined

/** The page she sees, until the cleanup. */
export function showFrame(frame: PageFrame) {
  shown = frame
  return () => {
    if (shown === frame) shown = undefined
  }
}

/** The TV's lit item again (#3327): the remote goes back into the page she
 * sees, which stays as it is. False when nothing on it had the focus yet. */
export const landShown = () => !!shown?.land()

/** Back, before the page itself is left; false with nothing open over it. */
export const backShown = () => !!shown?.back()

/** Her lit tab again: the page she sees goes back to its top (#2885). */
export function toTop() {
  shown?.top()
}
