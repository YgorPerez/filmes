// A list that reads on as she scrolls: her highest Notas (#3197), and the titles of a studio, a country or a language
// (#3818).
import { use, useCallback, useEffect, useRef } from 'react'
import type { ViewNode } from './native-refs'
import { PageFrameContext } from './use-landing'
import { useViewport } from './viewport-root'

/** Calls `reach` when the piece it is put on is less than a screen away; the ref and the `onLayout` go on the piece. */
export function useNearEnd(reach: (() => void) | undefined) {
  const frame = use(PageFrameContext)
  const { height } = useViewport()
  const node = useRef<ViewNode>(null)
  const look = useCallback(() => {
    if (!reach || !node.current) return
    frame?.keep(node.current, (offset, top) => {
      if (top < offset + height * 2) reach()
      return offset
    })
  }, [frame, height, reach])
  useEffect(() => {
    look()
    return frame?.watch(look)
  }, [frame, look])
  return { ref: node, onLayout: look }
}
