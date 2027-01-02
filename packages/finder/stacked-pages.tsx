import { useLayoutEffect, type ReactNode } from 'react'
import { Keyboard, StyleSheet, View } from 'react-native'
import { isUnderTitle } from './routes'

/** The phone's pages, one over the other, of which only the last shows.
 * `name`: the page's route in the stack. */
export function StackedPages({
  pages,
}: {
  pages: readonly { key: string; name: string; page: ReactNode }[]
}) {
  const names = pages.map(({ name }) => name)
  return pages.map(({ key, page }, i) => (
    <StackedPage
      key={key}
      place={
        i === pages.length - 1
          ? 'top'
          : isUnderTitle(names, i)
            ? 'underTitle'
            : 'hidden'
      }
    >
      {page}
    </StackedPage>
  ))
}

/** The page right under a title keeps its place and size. With `display: none`
 * it lost both, and Back had to lay out the whole page again (#4871). Android
 * does not draw a clear page either. Under any other page it is hidden with
 * `display: none`: keeping its size there made Reprodução slower to open.
 * Each page is its own container from the start, so that hiding it moves none
 * of its views. */
function StackedPage({
  place,
  children,
}: {
  place: 'top' | 'underTitle' | 'hidden'
  children: ReactNode
}) {
  const clear = place === 'underTitle'
  useLayoutEffect(() => {
    // A page out of sight would keep its field focused, and the keyboard up.
    if (clear) Keyboard.dismiss()
  }, [clear])
  return (
    <View
      collapsable={false}
      aria-hidden={clear}
      importantForAccessibility={clear ? 'no-hide-descendants' : 'auto'}
      style={[StyleSheet.absoluteFill, place !== 'top' && styles[place]]}
    >
      {children}
    </View>
  )
}

const styles = StyleSheet.create({
  underTitle: { opacity: 0, pointerEvents: 'none' },
  hidden: { display: 'none' },
})
