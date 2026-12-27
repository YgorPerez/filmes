// The bar of what the TV plays, on its remote (#3764): the drag of the
// player's bar (`seek-drag.ts`), and one seek, when she lets go.
import { useRef, useState } from 'react'
import { View, type GestureResponderEvent } from 'react-native'
import { FinderDevice } from './device'
import { barClock, seekDrag, type SeekDrag } from './seek-drag'
import { Text } from './ui/text'
import { useAskedPlace } from './use-asked-place'

const STEP_MS = 10_000

/** The finger on the bar: where it pressed, and the mark, where the film
 * was then. */
type Press = {
  x: number
  pageX: number
  pageY: number
  from: number
  rule: SeekDrag
}

type Bar = {
  /** In milliseconds. */
  position: number
  duration: number
  seek: (to: number) => void
}

function useBarDrag({ position, duration, seek }: Bar) {
  const width = useRef(0)
  const press = useRef<Press>(undefined)
  const [drag, setDrag] = useState<{ from: number; to: number }>()
  const end = () => {
    press.current = undefined
    setDrag(undefined)
  }
  /** Moves the press, and says where she goes; none with no press. */
  function moved({ nativeEvent }: GestureResponderEvent) {
    const now = press.current
    if (!now || !width.current) return
    const { pageX, pageY } = nativeEvent
    const finger = now.x + pageX - now.pageX
    const x = Math.min(width.current, Math.max(0, finger))
    const mark = (now.from / duration) * width.current
    now.rule = seekDrag(
      x - mark,
      Math.hypot(pageX - now.pageX, pageY - now.pageY),
      now.rule,
      {
        up: now.pageY - pageY,
        along: finger - mark,
        second: (width.current * 1000) / duration,
      },
    )
    if (now.rule.back) FinderDevice.tick()
    const { dragging, near, slow } = now.rule
    const seconds = dragging && near ? 0 : slow?.seconds
    const to =
      seconds === undefined
        ? Math.round((x / width.current) * duration)
        : Math.min(duration, Math.max(0, now.from + seconds * 1000))
    return { from: now.from, to, dragging, stays: dragging && to === now.from }
  }
  return {
    drag,
    bar: {
      onLayout: ({
        nativeEvent,
      }: {
        nativeEvent: { layout: { width: number } }
      }) => {
        width.current = nativeEvent.layout.width
      },
      onStartShouldSetResponder: () => true,
      // The page under it does not scroll with her finger.
      onResponderTerminationRequest: () => false,
      onResponderGrant: ({ nativeEvent }: GestureResponderEvent) => {
        const { locationX: x, pageX, pageY } = nativeEvent
        const mark = (position / duration) * width.current
        const rule = seekDrag(x - mark, 0)
        press.current = { x, pageX, pageY, from: position, rule }
        // Nor does its ScrollView take the finger that goes up.
        return true
      },
      onResponderMove: (event: GestureResponderEvent) => {
        const now = moved(event)
        if (now?.dragging) setDrag(now)
      },
      onResponderRelease: (event: GestureResponderEvent) => {
        const now = moved(event)
        end()
        if (now && !now.stays) seek(now.to)
      },
      onResponderTerminate: end,
    },
  }
}

const percent = (part: number, whole: number) =>
  `${Math.min(1, part / whole) * 100}%` as const

/** Where the title is, and the times under it. The screen reader moves it 10
 * seconds at a time. */
export function RemoteBar(film: Bar) {
  const { duration } = film
  const { position, seek } = useAskedPlace(film)
  const { drag, bar } = useBarDrag({ position, duration, seek })
  const at = percent(drag?.to ?? position, duration)
  const step = (by: number) =>
    seek(Math.min(duration, Math.max(0, position + by)))
  const time = 'text-caption tabular-nums text-fg'
  return (
    <View>
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="Posição"
        accessibilityValue={{
          text: `${barClock(position)} de ${barClock(duration)}`,
        }}
        accessibilityActions={[
          { name: 'increment', label: 'Avançar 10 s' },
          { name: 'decrement', label: 'Voltar 10 s' },
        ]}
        onAccessibilityAction={({ nativeEvent }) =>
          step(nativeEvent.actionName === 'increment' ? STEP_MS : -STEP_MS)
        }
        {...bar}
        className="h-control-lg justify-center"
      >
        <View className="pointer-events-none h-1.5 rounded-full bg-fg/30">
          <View className="h-full rounded-full bg-mark" style={{ width: at }} />
          {drag && (
            <View
              testID="seek-mark"
              className="absolute inset-y-0 -ml-[3px] aspect-square rounded-full bg-fg"
              style={{ left: percent(drag.from, duration) }}
            />
          )}
          <View
            className="absolute -top-[5px] -ml-2 size-4 rounded-full bg-mark"
            style={{ left: at }}
          />
        </View>
        {drag && (
          // Along the bar with the thumb, and inside it at both ends.
          <View
            className="pointer-events-none absolute bottom-full rounded-sm bg-raised px-2 py-1"
            style={{ left: at, transform: [{ translateX: `-${at}` }] }}
          >
            <Text variant="control" className="tabular-nums">
              {barClock(drag.to)}
            </Text>
          </View>
        )}
      </View>
      <View
        importantForAccessibility="no-hide-descendants"
        className="pointer-events-none -mt-2 flex-row justify-between"
      >
        <Text className={time}>{barClock(position)}</Text>
        <Text className={time}>−{barClock(duration - position)}</Text>
      </View>
    </View>
  )
}
