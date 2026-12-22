import { createContext, useContext, useState, type ReactNode } from 'react'
import { useWindowDimensions, View } from 'react-native'
import {
  insideBars,
  NO_INSETS,
  pagePadding,
  sameSize,
  viewportSize,
  type Insets,
  type Size,
} from './viewport'

const Measured = createContext<Size | null>(null)
const Bars = createContext(NO_INSETS)

// Measures the app's root view so every screen follows rotation, phone and TV.
// `insets` are the system bars' (#2885): JavaScript alone keeps clear of them.
export function ViewportRoot({
  children,
  insets = NO_INSETS,
}: {
  children: ReactNode
  insets?: Insets
}) {
  const [size, setSize] = useState<Size | null>(null)
  return (
    <View
      style={{ flex: 1 }}
      onLayout={(event) => {
        const { width, height } = event.nativeEvent.layout
        setSize((current) =>
          sameSize(current, { width, height }) ? current : { width, height },
        )
      }}
    >
      <Bars.Provider value={insets}>
        <Measured.Provider value={size}>{children}</Measured.Provider>
      </Bars.Provider>
    </View>
  )
}

/** The size of a page, between the system bars. */
export function useViewport() {
  return insideBars(
    viewportSize(useWindowDimensions(), useContext(Measured)),
    useInsets(),
  )
}

/** The system bars, for what paints under them: the tab bar, and a Modal,
 * whose window is its own. */
export function useInsets() {
  return useContext(Bars)
}

/** What a full-screen Modal shows, clear of the system bars; `className` is
 * its tone, which they lie over. */
export function BarRoom({
  className,
  children,
}: {
  className: string
  children: ReactNode
}) {
  return (
    <View
      className={'flex-1 ' + className}
      style={pagePadding(useInsets(), false)}
    >
      {children}
    </View>
  )
}
