import { use, useEffect, useRef, useState } from 'react'
import type { ViewNode } from './native-refs'
import { PageFrameContext } from './use-landing'
import { useViewport } from './viewport-root'

/** Whether the card of `row` is on the screen (#4419): a list draws the ones
 * near it too. It asks only while `asks`, and what it saw is of that row, since
 * a list gives a card's views to another one. */
export function useInSight(row: string, asks: boolean) {
  const frame = use(PageFrameContext)
  const { height } = useViewport()
  const node = useRef<ViewNode>(null)
  const [seen, see] = useState<string>()
  // At each draw too: the page may move a card with no scroll.
  useEffect(() => {
    if (!asks) return
    const gone = new AbortController()
    const look = () =>
      node.current?.measureInWindow((_x, y, _width, tall) => {
        if (!gone.signal.aborted)
          see(tall > 0 && y < height && y + tall > 0 ? row : undefined)
      })
    look()
    const leave = frame?.watch(look)
    return () => {
      gone.abort()
      leave?.()
    }
  })
  return { node, seen: asks && seen === row }
}
