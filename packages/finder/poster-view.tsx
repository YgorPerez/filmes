// The phone's poster over the whole screen (#3497), as the site's
// (`frontend/src/ui/ds/poster-view.tsx`): a pinch, two taps and a drag, which
// Gesture Handler hears and Reanimated draws on Android's own thread. How far
// each takes it is poster-zoom.ts's. Only title-header.tsx comes here, on the
// tap that opens it: the TV never does, so it loads neither library.
import { StyleSheet, View } from 'react-native'
import { Modal } from './page-modal'
import {
  GestureDetector,
  GestureHandlerRootView,
  useCompetingGestures,
  usePanGesture,
  usePinchGesture,
  useSimultaneousGestures,
  useTapGesture,
} from 'react-native-gesture-handler'
import Animated, {
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'
import { IconButton } from './app-icon'
import { large } from './home-hero'
import { Image } from './image'
import {
  dragged,
  pinched,
  posterSize,
  tapped,
  WHOLE,
  within,
  type Zoom,
} from './poster-zoom'
import { pagePadding, type Size } from './viewport'
import { useInsets, useViewport } from './viewport-root'

/** What two taps do takes this long. `still` decides whether it does:
 * Reanimated's own reading of the phone's setting is from when the app
 * opened. */
const COMES = {
  duration: 220,
  easing: Easing.out(Easing.quad),
  reduceMotion: ReduceMotion.Never,
}

/** How long the second tap may take, as Android's own. */
const SECOND_TAP = 300

/** The poster's zoom under her fingers, on a screen of this size. */
function useZoom(screen: Size, still: boolean) {
  const zoom = useSharedValue<Zoom>(WHOLE)
  const pan = usePanGesture({
    // Two fingers move it by the middle of both, so it stays under them.
    averageTouches: true,
    onUpdate: ({ changeX, changeY }) => {
      zoom.set(dragged(zoom.get(), changeX, changeY, screen))
    },
  })
  const pinch = usePinchGesture({
    onUpdate: ({ scaleChange, focalX, focalY }) => {
      zoom.set(
        pinched(zoom.get(), scaleChange, { x: focalX, y: focalY }, screen),
      )
    },
  })
  const taps = useTapGesture({
    numberOfTaps: 2,
    maxDelay: SECOND_TAP,
    onActivate: (at) => {
      const next = tapped(zoom.get(), at, screen)
      zoom.set(still ? next : withTiming(next, COMES))
    },
  })
  // A drag or a pinch is not two taps, however quick.
  const gesture = useCompetingGestures(
    useSimultaneousGestures(pan, pinch),
    taps,
  )
  return { zoom, gesture }
}

export function PosterView({
  title,
  poster,
  still,
  close,
}: {
  title: string
  /** The picture the page already shows. */
  poster: string
  /** The phone asks for less motion: only her fingers move it. */
  still: boolean
  close: () => void
}) {
  const screen = useViewport()
  const insets = useInsets()
  return (
    <Modal
      visible
      animationType={still ? 'none' : 'fade'}
      onRequestClose={close}
    >
      {/* A Modal is another window: the app's own root does not reach it. */}
      <GestureHandlerRootView style={styles.whole}>
        <View className="flex-1 bg-canvas" style={pagePadding(insets, false)}>
          <Stage
            name={`Pôster de ${title}`}
            poster={poster}
            still={still}
            width={screen.width}
            height={screen.height}
          />
          <View
            className="absolute rounded-full bg-raised"
            style={{ top: insets.top + 12, left: insets.left + 12 }}
          >
            <IconButton icon="close" label="Fechar" onPress={close} />
          </View>
        </View>
      </GestureHandlerRootView>
    </Modal>
  )
}

/** What her fingers touch, the whole screen, with the poster in its middle. */
function Stage({
  name,
  poster,
  still,
  width,
  height,
}: Size & { name: string; poster: string; still: boolean }) {
  const { zoom, gesture } = useZoom({ width, height }, still)
  const place = useAnimatedStyle(() => {
    // Again within the screen, which may have turned since.
    const { scale, x, y } = within(zoom.get(), { width, height })
    return { transform: [{ translateX: x }, { translateY: y }, { scale }] }
  }, [zoom, width, height])
  return (
    <GestureDetector gesture={gesture}>
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={name}
        className="flex-1 items-center justify-center"
      >
        <Animated.View style={[posterSize({ width, height }), place]}>
          {/* The page's own until the large one comes, and if it never does. */}
          {[...new Set([poster, large(poster)])].map((uri) => (
            <Image
              key={uri}
              accessible={false}
              source={{ uri }}
              resizeMode="contain"
              style={StyleSheet.absoluteFill}
            />
          ))}
        </Animated.View>
      </View>
    </GestureDetector>
  )
}

const styles = StyleSheet.create({ whole: { flex: 1 } })
