// The phone's vote card under a finger (#3313, #3482): Gesture Handler hears
// the finger and Reanimated moves the card on Android's own thread, so it
// follows even while JavaScript is busy. The rule of the swipe is
// vote-swipe.ts's. The TV has none: vote-stage.tsx never comes here for it, so
// it loads neither library.
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { StyleSheet } from 'react-native'
import {
  GestureDetector,
  GestureHandlerRootView,
  usePanGesture,
  type PanGesture,
} from 'react-native-gesture-handler'
import Animated, {
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import { useStill } from './use-still'
import type { Size } from './viewport'
import {
  behindScale,
  draggedCard,
  exitBy,
  LEAVES,
  faceScale,
  letGo,
  swipeOf,
  type Side,
} from './vote-swipe'

/** Which way a card goes, and how near it is to its end, from 0 to 1. */
export type Cue = {
  side?: Side
  near: SharedValue<number>
  /** Letting go here answers. */
  answers: boolean
  /** The phone asks for less motion: only the finger moves anything. */
  still: boolean
}

export type Swipe = {
  cue: Cue
  x: SharedValue<number>
  y: SharedValue<number>
  gesture: PanGesture
  /** Off the screen, by its side. */
  leave: (side: Side) => void
  /** Back to its place. */
  home: () => void
}

/** `useStill` decides what moves; Reanimated's own reading of the phone's
 * setting is from when the app opened. */
const reduceMotion = ReduceMotion.Never

/** Back to its place with the speed the finger left it, and a little past. */
const SETTLE = { mass: 1, stiffness: 230, damping: 22, reduceMotion }

/** What `swipeOf` says of a finger that has not moved. */
const NOWHERE = 'undefined false'

const FADE = { duration: 120, reduceMotion }

const LEAVE = {
  duration: LEAVES,
  easing: Easing.out(Easing.quad),
  reduceMotion,
}

export type Swiping = {
  /** Answers by `side`: whether the card left with it. */
  answer: (side: Side, swipe: Swipe) => boolean
  /** Let go before the line. */
  short?: () => void
  onHold?: (held: boolean) => void
  /** Her answer is on its way: the card is not hers to move. */
  busy?: boolean
}

function useSwipe({ answer, short, onHold, busy = false }: Swiping): Swipe {
  const x = useSharedValue(0)
  const y = useSharedValue(0)
  const near = useSharedValue(0)
  /** Where the finger touched, then what it had moved by when the gesture
   * began to count: the distance is always from the touch. */
  const from = useSharedValue({ x: 0, y: 0, moved: false })
  const told = useSharedValue(NOWHERE)
  const still = useStill()
  const [cue, setCue] = useState<Pick<Cue, 'side' | 'answers'>>({
    answers: false,
  })
  const point = (side: Side | undefined, answers: boolean) =>
    setCue({ side, answers })

  const home = () => {
    point(undefined, false)
    near.set(withTiming(0, FADE))
    x.set(still ? 0 : withSpring(0, SETTLE))
    y.set(still ? 0 : withSpring(0, SETTLE))
  }
  const leave = (side: Side) => {
    point(side, true)
    near.set(withTiming(1, FADE))
    if (still) {
      x.set(0)
      y.set(0)
      return
    }
    const { axis, to } = exitBy(side)
    const away = axis === 'x' ? x : y
    away.set(withTiming(to, LEAVE))
  }

  // The gesture stays the same through a drag, whatever is drawn meanwhile.
  const latest = useRef<(end: ReturnType<typeof letGo>) => void>(undefined)
  const hold = useRef(onHold)
  const [held] = useState(() => () => hold.current?.(true))
  const [released] = useState(
    () => (end: ReturnType<typeof letGo>) => latest.current?.(end),
  )

  const follow = (dx: number, dy: number) => {
    'worklet'
    const now = swipeOf(dx, dy)
    x.set(dx)
    y.set(dy)
    near.set(now.near)
    const say = `${now.side} ${now.answers}`
    if (told.get() === say) return
    told.set(say)
    scheduleOnRN(point, now.side, now.answers)
  }
  const gesture = usePanGesture({
    enabled: !busy,
    minDistance: 0,
    onBegin: ({ absoluteX, absoluteY }) => {
      from.set({ x: absoluteX, y: absoluteY, moved: false })
      told.set(NOWHERE)
      scheduleOnRN(held)
    },
    onActivate: ({ absoluteX, absoluteY, translationX, translationY }) => {
      const touched = from.get()
      from.set({
        x: absoluteX - translationX - touched.x,
        y: absoluteY - translationY - touched.y,
        moved: true,
      })
      follow(absoluteX - touched.x, absoluteY - touched.y)
    },
    onUpdate: ({ translationX, translationY }) => {
      follow(from.get().x + translationX, from.get().y + translationY)
    },
    onDeactivate: ({
      translationX,
      translationY,
      velocityX,
      velocityY,
      canceled,
    }) => {
      const dx = from.get().x + translationX
      const dy = from.get().y + translationY
      const end = letGo(dx, dy, canceled)
      // One that answers waits where it is: JavaScript says whether it leaves.
      if (!end.side) {
        near.set(withTiming(0, FADE))
        x.set(still ? 0 : withSpring(0, { ...SETTLE, velocity: velocityX }))
        y.set(still ? 0 : withSpring(0, { ...SETTLE, velocity: velocityY }))
      }
      scheduleOnRN(released, end)
    },
    // A touch that never moved is not a drag: it only asks for more.
    onFinalize: () => {
      if (!from.get().moved) scheduleOnRN(released, letGo(0, 0, false))
    },
  })
  const swipe: Swipe = {
    cue: { ...cue, near, still },
    x,
    y,
    gesture,
    leave,
    home,
  }
  useLayoutEffect(() => {
    hold.current = onHold
    latest.current = ({ side, short: less }) => {
      onHold?.(false)
      point(undefined, false)
      if (side && !answer(side, swipe)) home()
      if (less) short?.()
    }
  })
  return swipe
}

/** Gives what it holds the swipe of the card in it. */
export function Finger({
  children,
  ...swiping
}: Swiping & { children: (swipe: Swipe) => ReactNode }) {
  return children(useSwipe(swiping))
}

/** The top card, which her finger moves, over the one that comes after it. */
export function SwipeCard({
  swipe,
  size,
  stamp,
  behind,
  children,
}: {
  swipe: Swipe
  size: Size
  stamp: (side: Side) => ReactNode
  behind?: ReactNode
  children: ReactNode
}) {
  const { side, answers } = swipe.cue
  return (
    <GestureHandlerRootView style={size}>
      {behind && <Behind cue={swipe.cue}>{behind}</Behind>}
      <Dragged swipe={swipe}>
        {children}
        {side && answers && stamp(side)}
      </Dragged>
    </GestureHandlerRootView>
  )
}

function Dragged({ swipe, children }: { swipe: Swipe; children: ReactNode }) {
  const { x, y, gesture } = swipe
  const { still } = swipe.cue
  const place = useAnimatedStyle(() => {
    const card = draggedCard(x.get(), y.get(), still)
    return {
      transform: [
        { translateX: card.x },
        { translateY: card.y },
        { rotate: `${card.tilt}deg` },
      ],
    }
  }, [x, y, still])
  return (
    <GestureDetector gesture={gesture}>
      <Animated.View testID="swipe-card" style={[styles.card, place]}>
        {children}
      </Animated.View>
    </GestureDetector>
  )
}

function Behind({ cue, children }: { cue: Cue; children: ReactNode }) {
  const { near, still } = cue
  const place = useAnimatedStyle(
    () => ({ transform: [{ scale: behindScale(near.get(), still) }] }),
    [near, still],
  )
  return (
    <Animated.View
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={[StyleSheet.absoluteFill, styles.under, place]}
    >
      {children}
    </Animated.View>
  )
}

/** What takes its colour as the card nears its end, up to `most`. */
export function Tint({
  near,
  most = 1,
  children,
}: {
  near: SharedValue<number>
  most?: number
  children: ReactNode
}) {
  const colour = useAnimatedStyle(
    () => ({ opacity: most * near.get() }),
    [near, most],
  )
  return (
    <Animated.View style={[StyleSheet.absoluteFill, styles.under, colour]}>
      {children}
    </Animated.View>
  )
}

/** The round button of one side, which grows as the card goes there. */
export function Growing({
  cue: { near, side: to, still },
  side,
  children,
}: {
  cue: Cue
  side: Side
  children: ReactNode
}) {
  const goes = to === side
  const size = useAnimatedStyle(
    () => ({ transform: [{ scale: goes ? faceScale(near.get(), still) : 1 }] }),
    [near, goes, still],
  )
  return <Animated.View style={size}>{children}</Animated.View>
}

const styles = StyleSheet.create({
  card: { flex: 1 },
  under: { pointerEvents: 'none' },
})
