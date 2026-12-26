import {
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { seekDrag, type SeekDrag } from '@filmes/finder/seek-drag'
import { buzz } from './buzz'

/** What a bar knows of the film; its times are all in the same unit. */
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
  rule: SeekDrag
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
    .querySelector<HTMLElement>('[role=slider], input')
    ?.focus({ preventScroll: true, focusVisible: false })
  const from = film.currentTime
  return {
    pointer: event.pointerId,
    x: event.clientX,
    y: event.clientY,
    from,
    rule: seekDrag(placed(event, from, film.duration).distance, 0),
  }
}

/** Moves the press: where she goes, and where on the screen the thumb is. */
function dragged(press: Press, event: Pointer, duration: number) {
  const { mark, distance, to } = placed(event, press.from, duration)
  const moved = Math.hypot(event.clientX - press.x, event.clientY - press.y)
  press.rule = seekDrag(distance, moved, press.rule)
  if (press.rule.back) buzz()
  return press.rule.dragging && press.rule.near
    ? { to: press.from, clientX: mark }
    : { to, clientX: event.clientX }
}

const inUnit = (unit: 'hour' | 'minute' | 'second') =>
  new Intl.NumberFormat('pt-BR', { style: 'unit', unit, unitDisplay: 'long' })

const inHours = inUnit('hour')
const inMinutes = inUnit('minute')
const inSeconds = inUnit('second')
const asOne = new Intl.ListFormat('pt-BR', { type: 'unit', style: 'long' })

/** "7 minutos e 3 segundos", as Video.js says a time; it keeps its own
 * function to itself. */
function phrase(time: number) {
  const hours = Math.floor(time / 3600)
  const minutes = Math.floor((time % 3600) / 60)
  const seconds = Math.floor(time % 60)
  return asOne.format([
    ...(hours ? [inHours.format(hours)] : []),
    ...(minutes ? [inMinutes.format(minutes)] : []),
    ...(seconds || time < 1 ? [inSeconds.format(seconds)] : []),
  ])
}

/** The place under the finger, in the slider's own words. */
export const spokenPlace = ({ to, duration }: BarDrag) =>
  `${phrase(to)} de ${phrase(duration)}`

/** A mouse let go where the browser did not see it. */
const letGoAway = (event: Pointer) =>
  event.pointerType !== 'touch' && !event.buttons

/** The drag on the player's bar (#3762). Video.js's slider seeks all along a
 * drag and when the browser takes it away. So it only hears that the pointer
 * is over it, which moves the time and the frame, and one click when she lets
 * go: the film goes there once, or not at all. The keys stay its own. */
export function useSeekDrag(duration: number) {
  const press = useRef<Press>(undefined)
  const [drag, setDrag] = useState<BarDrag>()
  const end = () => {
    press.current = undefined
    setDrag(undefined)
  }

  // The film went away under the finger, as when the same file opens again:
  // the drag was of it, not of the one that comes.
  const gone = !(duration > 0)
  if (gone && drag) setDrag(undefined)
  useEffect(() => {
    if (gone) press.current = undefined
  }, [gone])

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
      if (event.pointerId !== now.pointer) return
      if (letGoAway(event)) return end()
      const { to, clientX } = dragged(now, event, film.duration)
      if (!now.rule.dragging) return
      setDrag({ from: now.from, to, duration: film.duration })
      props.onPointerMove?.({ ...event, clientX })
    },
    onPointerUp(event) {
      const now = press.current
      if (event.pointerId !== now?.pointer) return
      event.stopPropagation()
      dragged(now, event, film.duration)
      end()
      if (now.rule.dragging && now.rule.near) return
      props.onPointerDown?.(event)
      props.onPointerUp?.(event)
    },
    onPointerLeave(event) {
      // Another finger's says nothing of the drag.
      if (event.pointerId === (press.current?.pointer ?? event.pointerId))
        props.onPointerLeave?.(event)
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
