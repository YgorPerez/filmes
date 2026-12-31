// Explorar's grid of posters, in the size this device keeps (#2942).
import { use, useRef, type ReactNode } from 'react'
import { Platform, Text, View } from 'react-native'
import { Choice, label } from './access'
import type { ViewNode } from './native-refs'
import { theme } from './theme'
import { PageFrameContext } from './use-landing'
import { keptOffset } from './viewport'

/** Under a grid, what brings the next titles. On the TV, Up from it goes back
 * to the column she left (`FinderHost.kt`, #4878). */
export function MoreTitles({ onPress }: { onPress?: () => void }) {
  return (
    <Choice onPress={onPress} testID="grid/more">
      <Text className={label}>Mais resultados</Text>
    </Choice>
  )
}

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
      // Fabric can mount posters beside a testID-only view. On TV they must
      // stay inside it for FinderHost to find the grid from the focused card.
      collapsable={!Platform.isTV}
      testID="grid"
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
