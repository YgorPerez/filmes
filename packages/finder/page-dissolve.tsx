// A page of the TV's shell dissolves into the next (#3958). The one she left
// is drawn over the new one and fades: there is always a page under it, so no
// black, and it never comes back. Only the picture of it stays: the focus, OK
// and the screen reader are the new page's from its first frame. The fade is
// Android's, by React Native's own driver, with nothing of JavaScript per
// frame and without Reanimated, which the TV does not load.
import {
  use,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import {
  Animated,
  AppState,
  DeviceEventEmitter,
  Easing,
  StyleSheet,
  type LayoutChangeEvent,
  type ViewStyle,
} from 'react-native'
import { landShown } from './page-frame'
import { LeavingContext } from './page-modal'
import { pictureArrival, PictureArrival } from './picture-arrival'

const DISSOLVE_MS = 250
/** A page that comes sooner than this comes with no skeleton before it. */
const PATIENCE_MS = 150

const fade = (value: Animated.Value, toValue: number, delay = 0) =>
  Animated.timing(value, {
    toValue,
    delay,
    duration: DISSOLVE_MS,
    easing: Easing.bezier(0.45, 0, 0.55, 1),
    useNativeDriver: true,
    isInteraction: false,
  })

/** What ends the dissolve before its time: an arrow, or the player over the
 * app, where it would wait for her to come back. */
function CutShort({ cut }: { cut: () => void }) {
  const now = useEffectEvent(cut)
  useEffect(() => {
    // The app's window tells it as the key goes down (FinderHost.kt). React
    // Native tells a tap only at its release, and a held key 300 ms later.
    const arrow = DeviceEventEmitter.addListener('FinderArrow', () => now())
    const away = AppState.addEventListener('change', (state) => {
      if (state !== 'active') now()
    })
    return () => {
      arrow.remove()
      away.remove()
    }
  }, [])
  return null
}

/** Android's own: nothing inside takes the remote (`TVFocusGuideView`'s
 * `focusable={false}`, which React Native's types do not have on a View). */
const NO_FOCUS = { tvFocusable: false }
/** Said in so many words: with the prop only taken away, react-native-tvos
 * reads `false`, and a page kept for Back would never take the remote again
 * (#4877). */
const TAKES_FOCUS = { tvFocusable: true, focusable: false }

export function Dissolve({
  leaving,
  left,
  over,
  gone,
  children,
}: {
  /** She left this page: it fades, and says when it is over. */
  leaving: boolean
  /** She is on another page: this one dissolves, or waits unseen for Back. */
  left: boolean
  /** It comes over another page of hers, and not as the app opens. */
  over: boolean
  gone: () => void
  children: ReactNode
}) {
  const [opacity] = useState(() => new Animated.Value(1))
  const [arrival] = useState(() => pictureArrival(over))
  // What she brings into sight later is there at once.
  useEffect(() => {
    if (!over) arrival.done()
  }, [over, arrival])
  // Kept for Back (#4877), the page takes the remote where she left it as this
  // view has a size again: Android gives no focus to what is hidden, and nothing
  // inside a hidden view hears of a new layout. React Native may still run the
  // first request before it shows the page, so it asks again two frames later.
  const unseen = useRef(false)
  const asking = useRef<number>(undefined)
  // `Activity` cleans up the effects of the page it hides.
  useEffect(
    () => () => {
      unseen.current = true
      if (asking.current !== undefined) cancelAnimationFrame(asking.current)
    },
    [],
  )
  const landAsItShows = ({ nativeEvent }: LayoutChangeEvent) => {
    if (!unseen.current || !nativeEvent.layout.height) return
    unseen.current = false
    landShown()
    asking.current = requestAnimationFrame(() => {
      asking.current = requestAnimationFrame(() => landShown())
    })
  }
  const ended = useEffectEvent(gone)
  useEffect(() => {
    if (!leaving) return
    const dissolve = fade(opacity, 0)
    dissolve.start(({ finished }) => {
      if (finished) ended()
    })
    return () => {
      dissolve.stop()
      // Kept for Back, it shows whole when she comes back (#4877).
      opacity.setValue(1)
    }
  }, [leaving, opacity])
  return (
    <Animated.View
      // The TV's window finds the page by these names, and has the remote back on
      // it from its first frame (`RailFocus` in FinderHost.kt).
      testID={leaving ? 'leaving' : 'shell-page'}
      collapsable={false}
      onLayout={landAsItShows}
      style={[StyleSheet.absoluteFill, leaving && styles.leaving, { opacity }]}
      // One picture of the whole page, which the graphics chip fades.
      renderToHardwareTextureAndroid={leaving}
      aria-hidden={leaving || undefined}
      // OK pressed as the page changed is not for the one she left.
      {...(leaving
        ? {
            ...NO_FOCUS,
            onClickCapture: (event: { stopPropagation: () => void }) =>
              event.stopPropagation(),
          }
        : TAKES_FOCUS)}
    >
      {leaving && <CutShort cut={gone} />}
      <LeavingContext value={left}>
        <PictureArrival value={arrival.duration}>{children}</PictureArrival>
      </LeavingContext>
    </Animated.View>
  )
}

/** The skeleton of a page on its way, over hers. */
export function OnItsWay({
  style,
  waits,
  children,
}: {
  style: ViewStyle
  /** There is a page under it, which stays in sight for a moment. */
  waits: boolean
  children: ReactNode
}) {
  const [opacity] = useState(() => new Animated.Value(waits ? 0 : 1))
  // The page came first: what of the skeleton is not in sight stays so.
  const late = use(LeavingContext)
  useEffect(() => {
    if (late) return
    if (!waits) {
      opacity.setValue(1)
      return
    }
    const appear = fade(opacity, 1, PATIENCE_MS)
    appear.start()
    return () => appear.stop()
  }, [waits, late, opacity])
  return (
    <Animated.View
      testID="on-its-way"
      className="z-10 bg-canvas"
      style={[StyleSheet.absoluteFill, style, { opacity }]}
    >
      {children}
    </Animated.View>
  )
}

const styles = StyleSheet.create({ leaving: { pointerEvents: 'none' } })
