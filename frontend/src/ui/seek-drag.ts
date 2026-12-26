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

/** A press that moves less than this is a click, as for Video.js. */
const CLICK = 3

/** A short buzz, where the browser has one. */
const buzz = () => {
  if ('vibrate' in navigator) navigator.vibrate(12)
}

/** The drag on the player's bar (#3762). Video.js's slider seeks all along a
 * drag and when the browser takes it away. So it only hears that the pointer
 * is over it, which moves the time and the frame, and one click when she lets
 * go: the film goes there once, or not at all. The keys stay its own. */
export function useSeekDrag() {
  const press = useRef<{
    pointer: number
    x: number
    y: number
    from: number
    moved: boolean
    rule: SeekDrag
  }>(undefined)
  const [drag, setDrag] = useState<BarDrag>()

  /** For the slider's `render`: its own props, with the pointer's changed. */
  function bar(props: ComponentProps<'div'>, film: Bar): ComponentProps<'div'> {
    type Pointer = ReactPointerEvent<HTMLDivElement>
    const placed = (event: Pointer, from: number) => {
      const { left, width } = event.currentTarget.getBoundingClientRect()
      const x = Math.min(left + width, Math.max(left, event.clientX))
      const mark = left + (from / film.duration) * width
      return {
        mark,
        distance: x - mark,
        to: width ? ((x - left) / width) * film.duration : from,
      }
    }
    const end = () => {
      press.current = undefined
      setDrag(undefined)
    }
    return {
      ...props,
      onPointerDown(event) {
        if (film.disabled || press.current) return
        event.stopPropagation()
        event.preventDefault()
        const element = event.currentTarget
        element.setPointerCapture(event.pointerId)
        element.querySelector<HTMLElement>('[role=slider]')?.focus({
          preventScroll: true,
          focusVisible: false,
        })
        const from = film.currentTime
        press.current = {
          pointer: event.pointerId,
          x: event.clientX,
          y: event.clientY,
          from,
          moved: false,
          rule: seekDrag(placed(event, from).distance),
        }
        props.onPointerMove?.(event)
      },
      onPointerMove(event) {
        const pressed = press.current
        if (!pressed) return props.onPointerMove?.(event)
        if (event.pointerId !== pressed.pointer) return
        // A mouse let go where the browser did not see it.
        if (event.pointerType !== 'touch' && !event.buttons) return end()
        if (
          !pressed.moved &&
          Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) <
            CLICK
        )
          return
        pressed.moved = true
        const { from } = pressed
        const { mark, distance, to } = placed(event, from)
        const before = pressed.rule.held
        pressed.rule = seekDrag(distance, pressed.rule)
        const { held } = pressed.rule
        if (held && !before) buzz()
        setDrag({ from, to: held ? from : to, duration: film.duration })
        props.onPointerMove?.(held ? { ...event, clientX: mark } : event)
      },
      onPointerUp(event) {
        const pressed = press.current
        if (event.pointerId !== pressed?.pointer) return
        event.stopPropagation()
        end()
        if (pressed.rule.held) return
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
    }
  }
  return { drag, bar }
}
