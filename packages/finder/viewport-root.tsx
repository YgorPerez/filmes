import { createContext, useContext, useState, type ReactNode } from 'react'
import { useWindowDimensions, View } from 'react-native'
import { sameSize, viewportSize, type Size } from './viewport'

const Measured = createContext<Size | null>(null)

// Measures the app's root view so every screen follows rotation, phone and TV.
export function ViewportRoot({ children }: { children: ReactNode }) {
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
      <Measured.Provider value={size}>{children}</Measured.Provider>
    </View>
  )
}

export function useViewport() {
  return viewportSize(useWindowDimensions(), useContext(Measured))
}
