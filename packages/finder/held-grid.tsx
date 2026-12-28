// Explorar's grid of posters, in the size this device keeps (#2942).
import { use, useRef, type ReactNode } from 'react'
import { View } from 'react-native'
import type { ViewNode } from './native-refs'
import { theme } from './theme'
import { PageFrameContext } from './use-landing'
import { keptOffset } from './viewport'

/** The grid, which keeps her place on the page when its lines come to hold
 * another number of posters: in another size, or the phone on its side. */
export function HeldGrid({
  columns,
  count,
  children,
}: {
  columns: number
  count: number
  children: ReactNode
}) {
  const frame = use(PageFrameContext)
  const box = useRef<ViewNode>(null)
  const was = useRef<{ columns: number; line: number }>(undefined)
  return (
    <View
      ref={box}
      onLayout={({ nativeEvent: { layout } }) => {
        const lines = Math.ceil(count / columns)
        if (!lines) return
        const now = {
          columns,
          line: (layout.height + theme.spacing.group) / lines,
        }
        const before = was.current
        was.current = now
        if (before && before.columns !== columns && box.current)
          frame?.keep(box.current, (offset, top) =>
            keptOffset(offset, top, before, now),
          )
      }}
    >
      {children}
    </View>
  )
}
