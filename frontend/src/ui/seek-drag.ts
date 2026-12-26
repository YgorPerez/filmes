import {
  useRef,
  useState,
  type ComponentProps,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { seekDrag, type SeekDrag } from '@filmes/finder/seek-drag'

/** What the player's bar knows of the film; its times are in seconds. */
type Bar = { currentTime: number; duration: number; disabled: boolean }

/** A drag on the bar: from the mark, where she was, to where she goes. */
export type BarDrag = Pick<Bar, 'duration'> & { from: number; to: number }

type Pointer = ReactPointerEvent<HTMLDivElement>

/** The pointer that is down on the bar. */
type Press = {
  pointer: number
  x: number
  y: number
  from: number
  moved: boolean
  rule: SeekDrag
}

/** A press that moves less than this is a click, as for Video.js. */
const CLICK = 3

/** A short buzz, where the browser has one. */
const buzz = () => {
  if ('vibrate' in navigator) navigator.vibrate(12)
}

/** Where the pointer is on the bar, and how far from the mark. */
function placed(event: Pointer, from: number, duration: number) {
  const { left, width } = event.currentTarget.getBoundingClientRect()
  const x = Math.min(left + width, Math.max(left, event.clientX))
  const mark = left + (from / duration) * width
  const to = width ? ((x - left) / width) * duration : from
  return { mark, distance: x - mark, to }
}

/** Presses the bar, which keeps the pointer until it is let go. */
function pressed(event: Pointer, film: Bar): Press {
  const bar = event.currentTarget
  bar.setPointerCapture(event.pointerId)
  bar
    .querySelector<HTMLElement>('[role=slider]')
    ?.focus({ preventScroll: true, focusVisible: false })
  const from = film.currentTime
  return {
    pointer: event.pointerId,
    x: event.clientX,
    y: event.clientY,
    from,
    moved: false,
    rule: seekDrag(placed(event, from, film.duration).distance),
  }
}

const clicking = (press: Press, event: Pointer) =>
  !press.moved &&
  Math.hypot(event.clientX - press.x, event.clientY - press.y) < CLICK

/** Moves the drag: where it goes, and where on the screen the thumb is. */
function dragged(press: Press, event: Pointer, duration: number) {
  const { from, rule } = press
  const { mark, distance, to } = placed(event, from, duration)
  press.moved = true
  press.rule = seekDrag(distance, rule)
  if (!press.rule.held) return { to, clientX: event.clientX }
  if (!rule.held) buzz()
  return { to: from, clientX: mark }
}

/** A mouse let go where the browser did not see it. */
const letGoAway = (event: Pointer) =>
  event.pointerType !== 'touch' && !event.buttons

/** The drag on the player's bar (#3762). Video.js's slider seeks all along a
 * drag and when the browser takes it away. So it only hears that the pointer
 * is over it, which moves the time and the frame, and one click when she lets
 * go: the film goes there once, or not at all. The keys stay its own. */
export function useSeekDrag() {
  const press = useRef<Press>(undefined)
  const [drag, setDrag] = useState<BarDrag>()
  const end = () => {
    press.current = undefined
    setDrag(undefined)
  }

  /** For the slider's `render`: its own props, with the pointer's changed. */
  const bar = (
    props: ComponentProps<'div'>,
    film: Bar,
  ): ComponentProps<'div'> => ({
    ...props,
    onPointerDown(event) {
      if (film.disabled || press.current) return
      event.stopPropagation()
      event.preventDefault()
      press.current = pressed(event, film)
      props.onPointerMove?.(event)
    },
    onPointerMove(event) {
      const now = press.current
      if (!now) return props.onPointerMove?.(event)
      if (event.pointerId !== now.pointer || clicking(now, event)) return
      if (letGoAway(event)) return end()
      const { to, clientX } = dragged(now, event, film.duration)
      setDrag({ from: now.from, to, duration: film.duration })
      props.onPointerMove?.({ ...event, clientX })
    },
    onPointerUp(event) {
      const now = press.current
      if (event.pointerId !== now?.pointer) return
      event.stopPropagation()
      end()
      if (now.rule.held) return
      props.onPointerDown?.(event)
      props.onPointerUp?.(event)
    },
    onLostPointerCapture(event) {
      // Not let go: the browser took the pointer for something else.
      if (event.pointerId === press.current?.pointer) {
        end()
        props.onPointerLeave?.(event)
      }
      props.onLostPointerCapture?.(event)
    },
  })
  return { drag, bar }
}
