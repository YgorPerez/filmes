// What moves on the TV's Início as she steps along a row (#3957). The posters
// beside the open card slide in RowSlide.kt, and the rows are Android's own
// scroll. Here the open card's picture and words crossfade, by React Native's
// own driver: nothing of JavaScript per frame, and no Reanimated, which the TV
// does not load.
import { useEffect, useRef, useState } from 'react'
import { Animated, DeviceEventEmitter, Easing } from 'react-native'

export const SLIDE_MS = 250
/** `ease-house` (DESIGN.md, Motion). */
export const SLIDE_CURVE: [number, number, number, number] = [0.16, 1, 0.3, 1]

/** A number that comes to `rest` from wherever it is sent, and is there at once
 * when an arrow goes down. */
function glide(rest: number, start: number) {
  const value = new Animated.Value(start)
  let cut = () => {}
  return {
    value,
    /** There now, without the rest of the way. */
    end: () => cut(),
    /** Jumps to `start` and comes back. `there`: it got to the end by itself. */
    from: (start: number, there?: () => void) => {
      cut()
      value.setValue(start)
      const movement = Animated.timing(value, {
        toValue: rest,
        duration: SLIDE_MS,
        easing: Easing.bezier(...SLIDE_CURVE),
        useNativeDriver: true,
        isInteraction: false,
      })
      const over = () => {
        arrow.remove()
        cut = () => {}
      }
      // As the key goes down (FinderHost.kt): a tap comes at its release.
      const arrow = DeviceEventEmitter.addListener('FinderArrow', () => cut())
      cut = () => {
        over()
        movement.stop()
        value.setValue(rest)
      }
      movement.start(({ finished }) => {
        if (!finished) return
        over()
        there?.()
      })
    },
  }
}

function useGlide(rest: number, start = rest) {
  const [one] = useState(() => glide(rest, start))
  useEffect(() => one.end, [one])
  return one
}

/** What stood in the open card's place as it opened, to fade out under it: none
 * when it is there at once. `waits`: the new one comes when it says `ready`,
 * or without it, `late`, after the time a movement takes. */
export function useCrossfade<Before>(
  before: () => Before | undefined,
  waits = false,
) {
  const [under, setUnder] = useState(before)
  const [fades] = useState(!!under)
  const [late, setLate] = useState(false)
  const { from, value } = useGlide(1, fades ? 0 : 1)
  const begun = useRef(!fades)
  const [ready] = useState(() => () => {
    if (begun.current) return
    begun.current = true
    from(0, () => setUnder(undefined))
  })
  useEffect(() => {
    if (!waits) {
      ready()
      return
    }
    const timer = setTimeout(() => {
      if (!begun.current) setLate(true)
      ready()
    }, SLIDE_MS)
    return () => clearTimeout(timer)
  }, [waits, ready])
  return { under, opacity: value, ready, late: late || !fades }
}
