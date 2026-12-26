// The rule of the phone's poster over the whole screen (#3497): how close it
// comes, where a pinch, a drag and two taps take it, and that no empty room
// shows past an edge while the poster is larger than the screen. Pure, and
// each a worklet: the poster follows the finger on Android's own thread, which
// cannot wait for JavaScript's.
import type { Size } from './viewport.ts'

/** How close the poster is, 1 being whole, and how far its middle is from the
 * screen's, in points. */
export type Zoom = { scale: number; x: number; y: number }

/** A place on the screen, from its top left corner. */
type Point = { x: number; y: number }

export const WHOLE: Zoom = { scale: 1, x: 0, y: 0 }

/** The closest it comes, and how close two taps bring it, as on the site. */
const MOST = 4
const TWO_TAPS = 2

/** A poster's shape, as every card of the app draws it. */
const SHAPE = 2 / 3

/** The whole poster on a screen, whichever of its sides ends first. */
export function posterSize({ width, height }: Size): Size {
  'worklet'
  return width < height * SHAPE
    ? { width, height: width / SHAPE }
    : { width: height * SHAPE, height }
}

/** `at`, no further than the edge of what is `drawn` on `screen`: in the
 * middle when it fits. */
function held(at: number, drawn: number, screen: number) {
  'worklet'
  const past = (drawn - screen) / 2
  return past > 0 ? Math.min(past, Math.max(-past, at)) : 0
}

/** How close it comes for a pinch that asked for `scale`. */
function limited(scale: number) {
  'worklet'
  return Math.min(MOST, Math.max(1, scale))
}

/** The nearest to `zoom` that the screen may show. */
export function within({ scale, x, y }: Zoom, screen: Size): Zoom {
  'worklet'
  const near = limited(scale)
  const { width, height } = posterSize(screen)
  return {
    scale: near,
    x: held(x, width * near, screen.width),
    y: held(y, height * near, screen.height),
  }
}

/** The poster at `scale`, with what is at `at` still there. */
function closer(zoom: Zoom, scale: number, at: Point, screen: Size): Zoom {
  'worklet'
  const near = limited(scale)
  const by = near / zoom.scale
  const x = at.x - screen.width / 2
  const y = at.y - screen.height / 2
  return within(
    { scale: near, x: x - (x - zoom.x) * by, y: y - (y - zoom.y) * by },
    screen,
  )
}

/** Two fingers around `at` that opened, or closed, `by` times. */
export function pinched(zoom: Zoom, by: number, at: Point, screen: Size): Zoom {
  'worklet'
  return closer(zoom, zoom.scale * by, at, screen)
}

/** A finger, or the middle of two, that moved. */
export function dragged(
  { scale, x, y }: Zoom,
  byX: number,
  byY: number,
  screen: Size,
): Zoom {
  'worklet'
  return within({ scale, x: x + byX, y: y + byY }, screen)
}

/** Two taps at `at`: what she tapped comes closer, or, if the poster already
 * was, the whole of it comes back. */
export function tapped(zoom: Zoom, at: Point, screen: Size): Zoom {
  'worklet'
  return zoom.scale > 1 ? WHOLE : closer(zoom, TWO_TAPS, at, screen)
}
