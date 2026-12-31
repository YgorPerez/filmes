import { useLayoutEffect, type ReactNode } from 'react'
import { Keyboard, StyleSheet, View } from 'react-native'

/** The phone's pages, one over the other, of which only the last shows. */
export function StackedPages({
  pages,
}: {
  pages: readonly { key: string; page: ReactNode }[]
}) {
  return pages.map(({ key, page }, i) => (
    <StackedPage key={key} under={i < pages.length - 1}>
      {page}
    </StackedPage>
  ))
}

/** One `under` another keeps its place and size. With `display: none` it lost
 * both, and Back had to lay out the whole page again, and put its views back
 * in the tree, before it could show it (#4871). Android does not draw a clear
 * page either. Each is its own container from the start, so that hiding it
 * moves none of its views. */
function StackedPage({
  under,
  children,
}: {
  under: boolean
  children: ReactNode
}) {
  useLayoutEffect(() => {
    // A page out of sight would keep its field focused, and the keyboard up.
    if (under) Keyboard.dismiss()
  }, [under])
  return (
    <View
      collapsable={false}
      aria-hidden={under}
      importantForAccessibility={under ? 'no-hide-descendants' : 'auto'}
      style={[StyleSheet.absoluteFill, under && styles.under]}
    >
      {children}
    </View>
  )
}

const styles = StyleSheet.create({
  under: { opacity: 0, pointerEvents: 'none' },
})
