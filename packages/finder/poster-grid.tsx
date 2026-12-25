// Explorar's grid of posters in the size this device keeps (#2942).
import {
  use,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { View } from 'react-native'
import { network } from './app-device'
import type { ViewNode } from './native-refs'
import {
  DEFAULT_POSTER_SIZE,
  posterSizeOf,
  type PosterSize,
} from './poster-size'
import { theme } from './theme'
import { PageFrameContext } from './use-landing'
import { keptOffset } from './viewport'

/** Beside each person's filters, in a slot no person has. */
const KEY = 'posters'

/** The size on this device, and how it changes. A device that cannot keep it
 * has it until the app closes. */
export function useKeptPosterSize() {
  const [size, setSize] = useState<PosterSize>(DEFAULT_POSTER_SIZE)
  useEffect(() => {
    void network('catalogo-local', { key: KEY }).then(
      (kept: { size?: unknown } | null) =>
        // One she chose meanwhile stays.
        setSize((now) =>
          now === DEFAULT_POSTER_SIZE ? posterSizeOf(kept?.size) : now,
        ),
      () => undefined,
    )
  }, [])
  const choose = useCallback((next: PosterSize) => {
    setSize(next)
    void network('catalogo-local', { key: KEY, memory: { size: next } }).catch(
      () => undefined,
    )
  }, [])
  return { size, choose }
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
