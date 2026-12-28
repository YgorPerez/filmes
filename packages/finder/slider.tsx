// A value on a track: under the finger on the phone, with the arrows on the TV
// (#3945). The TV's panels in the remote and the Aparência da legenda use it.
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import {
  Platform,
  TVFocusGuideView,
  useTVEventHandler,
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
} from 'react-native'
import { RING } from './focus-ring'
import { focusOn } from './question'
import { startsFocus } from './tv-focus'
import { Text } from './ui/text'
import { useLanding } from './use-landing'

export type Range = { min: number; max: number; step: number }

const between = (value: number, { min, max }: Range) =>
  Math.min(max, Math.max(min, value))

/** How far the finger goes before it drags: less may still scroll the page. */
const DRAG_FROM = 4

/** The ring and the room at each end of the track, for the thumb. */
const INSET = 3 + 8

export type Drag = {
  /** The finger is at this value. */
  follow: (to: number) => void
  /** She let go there; nowhere when the page took the touch to scroll. */
  settle: (to: number | undefined) => void
  /** The finger holds the slider: the page under it stays. */
  hold?: (on: boolean) => void
}

/** Where the finger is on the track, from its press to its release. */
function useDrag(range: Range, { follow, settle, hold }: Drag) {
  const width = useRef(0)
  const press = useRef<{ x: number; pageX: number; drags: boolean }>(undefined)
  function at({ nativeEvent: { pageX } }: GestureResponderEvent) {
    const long = width.current - 2 * INSET
    if (!press.current || long <= 0) return
    const x = press.current.x + pageX - press.current.pageX - INSET
    const { min, max, step } = range
    const steps = Math.round(((x / long) * (max - min)) / step)
    return between(min + steps * step, range)
  }
  function end(to: number | undefined) {
    press.current = undefined
    hold?.(false)
    settle(to)
  }
  return {
    onLayout: ({ nativeEvent }: LayoutChangeEvent) => {
      width.current = nativeEvent.layout.width
    },
    onStartShouldSetResponder: () => true,
    onResponderTerminationRequest: () => false,
    onResponderGrant: ({ nativeEvent }: GestureResponderEvent) => {
      const { locationX: x, pageX } = nativeEvent
      press.current = { x, pageX, drags: false }
    },
    onResponderMove: (event: GestureResponderEvent) => {
      const touch = press.current
      if (!touch) return
      if (!touch.drags) {
        if (Math.abs(event.nativeEvent.pageX - touch.pageX) < DRAG_FROM) return
        touch.drags = true
        hold?.(true)
      }
      const to = at(event)
      if (to !== undefined) follow(to)
    },
    onResponderRelease: (event: GestureResponderEvent) => end(at(event)),
    onResponderTerminate: () => end(undefined),
  }
}

/** How often a held arrow moves, as Android's own slider does. */
const HELD_MS = 50

/** ← and → while this is drawn, as the remote is on the slider or over a
 * video (#4521). React Native tells a short press
 * as the key comes up, and a held one as it starts and as it ends. */
export function Arrows({
  step,
  every = HELD_MS,
}: {
  step: (by: 1 | -1) => void
  /** How often a held one moves. */
  every?: number
}) {
  const [held, hold] = useState<1 | -1>()
  const again = useEffectEvent(step)
  useEffect(() => {
    if (!held) return
    const timer = setInterval(() => again(held), every)
    return () => clearInterval(timer)
  }, [held, every])
  useTVEventHandler(({ eventType, eventKeyAction }) => {
    const side = /^(?:long)?(left|right)$/i.exec(eventType)?.[1]
    if (!side) return
    const by = side.toLowerCase() === 'left' ? -1 : 1
    const long = eventType.startsWith('long')
    const ends = long && eventKeyAction !== 0
    hold(long && !ends ? by : undefined)
    if (!ends) step(by)
  })
  return null
}

/** The slider under its name and its value. One finger, the arrows or the
 * screen reader's own gesture move it. */
export function Slider({
  name,
  said,
  value,
  range,
  drag,
  preferred = false,
}: {
  name: string
  /** The value in words. */
  said: string
  value: number
  range: Range
  drag: Drag
  preferred?: boolean
}) {
  const { min, max, step } = range
  const [node, land] = useLanding(preferred)
  const [focused, setFocused] = useState(false)
  const track = useDrag(range, drag)
  const by = (stride: number) => {
    const to = between(value + stride, range)
    if (to !== value) drag.settle(to)
  }
  const tenth = Math.max(step, Math.round((max - min) / 10 / step) * step)
  const place = `${((value - min) / (max - min)) * 100}%` as const
  return (
    <View className="gap-1">
      <Text>
        {name} · {said}
      </Text>
      {/* The arrows are the slider's at its ends too. */}
      <TVFocusGuideView trapFocusLeft trapFocusRight>
        <View
          {...track}
          ref={node}
          focusable
          hasTVPreferredFocus={startsFocus(Platform.isTV, preferred)}
          onFocus={() => {
            if (Platform.isTV) focusOn(node.current)
            land()
            setFocused(true)
          }}
          onBlur={() => setFocused(false)}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={name}
          accessibilityValue={{ text: said }}
          accessibilityActions={[
            { name: 'increment', label: 'Aumentar' },
            { name: 'decrement', label: 'Diminuir' },
          ]}
          onAccessibilityAction={({ nativeEvent }) =>
            by(nativeEvent.actionName === 'increment' ? tenth : -tenth)
          }
          className={'h-control-lg justify-center rounded-sm px-2 ' + RING}
        >
          {focused && <Arrows step={(side) => by(side * step)} />}
          <View className="pointer-events-none h-1.5 rounded-full bg-fg/30">
            <View
              className="h-full rounded-full bg-fg"
              style={{ width: place }}
            />
            <View
              className="absolute -top-[7px] -ml-2.5 size-5 rounded-full bg-fg"
              style={{ left: place }}
            />
          </View>
        </View>
      </TVFocusGuideView>
    </View>
  )
}
