import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native'
import type { ScrollNode } from './native-refs'

type Measured = {
  measureInWindow(callback: (x: number, y: number) => void): void
}

/** The scroll of one page of hers (#2755): each route keeps its own, so Back
 * finds the page where she left it. */
export function pageFrame() {
  let node: ScrollNode | null = null
  let offset = 0
  return {
    attach: (next: ScrollNode | null) => {
      node = next
    },
    scrolled: (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      offset = event.nativeEvent.contentOffset.y
    },
    /** Brings a part of the page just under its top. */
    reveal: (target: Measured) => {
      const view = node
      if (!view) return
      target.measureInWindow((_, top) =>
        view
          .getNativeScrollRef()
          ?.measureInWindow((_, origin) =>
            view.scrollTo({ y: Math.max(0, offset + top - origin - 12) }),
          ),
      )
    },
    end: () => {
      node?.scrollToEnd()
    },
  }
}

export type PageFrame = ReturnType<typeof pageFrame>
