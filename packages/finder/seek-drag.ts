// The rule of a drag on a player's bar (#3762, #3942): when the thumb holds at
// the mark, the place she was at when the drag began, and when it goes second
// by second. The site's bars and the app's remote follow it, held to `precise`
// in seek-drag-golden.json; the app's own player still follows `drags` there,
// until #3943. Its distances are on the screen, in CSS pixels or dp.

/** A finger that moved less than this since the press is a click. */
const CLICK = 4
/** The thumb holds this near the mark. */
const HOLD = 2
/** Held, it follows the finger again beyond this. */
const LEAVE = 4
/** With the finger this far over the press, the bar goes second by second. */
const RISE = 40
/** It follows the finger again once she comes down below this. */
const FALL = 24
/** How far the finger goes for one of those seconds, at least. */
const STEP = 4

export type SeekDrag = {
  /** More than a click, for the rest of the press. Letting go of a click
   * always seeks. */
  dragging: boolean
  /** The thumb is at the mark. In a drag, letting go there does not seek. */
  near: boolean
  /** The thumb came back to the mark just now: the device vibrates. */
  back: boolean
  /** The bar goes second by second. */
  slow?: {
    /** Whole seconds from the mark to where she goes. */
    seconds: number
    /** Where the finger and the thumb were when it began. */
    began: { along: number; seconds: number }
  }
}

/** What going second by second needs to know of the finger. */
export type Rise = {
  /** How far it is over the press. */
  up: number
  /** Its distance from the mark, past the ends of the bar too. */
  along: number
  /** How long a second of the film is on the bar. */
  second: number
}

/** Where the bar goes second by second; none while the finger is low. A bar
 * where a second is longer than `STEP` keeps its own pace. */
function slowed(
  { up, along, second }: Rise,
  thumb: number,
  before: SeekDrag['slow'],
): SeekDrag['slow'] {
  if (up < (before ? FALL : RISE)) return undefined
  const began = before?.began ?? { along, seconds: Math.round(thumb / second) }
  const gone = Math.round((along - began.along) / Math.max(STEP, second))
  return { began, seconds: began.seconds + gone }
}

/** One more place of the finger: its `distance` from the mark along the bar,
 * and how far it `moved` from the press, in any direction. The press is the
 * first, with no `before`. Without a `rise` it never goes second by second. */
export function seekDrag(
  distance: number,
  moved: number,
  before?: SeekDrag,
  rise?: Rise,
): SeekDrag {
  const far = Math.abs(distance)
  const press = before ?? {
    dragging: false,
    near: far <= HOLD,
    back: false,
  }
  if (!press.dragging && moved < CLICK) return press
  const held = far <= (press.near ? LEAVE : HOLD)
  const slow = rise && slowed(rise, held ? 0 : distance, press.slow)
  const near = slow ? slow.seconds === 0 : held
  return { dragging: true, near, back: near && !press.near, slow }
}

/** A seek asked of a TV: where to, and where it was `from`, in ms. */
export type AskedPlace = { to: number; from: number }

/** The TV went there: what it reports is nearer the new place than the old
 * one, which one more report may still say. */
export const reached = ({ to, from }: AskedPlace, position: number) =>
  Math.abs(position - to) <= Math.abs(position - from)

/** "15:23", and "1:02:03" from the first hour on. */
export function barClock(milliseconds: number) {
  const seconds = Math.floor(milliseconds / 1000)
  const two = (value: number) => String(value % 60).padStart(2, '0')
  const minutes = Math.floor(seconds / 60)
  const start =
    minutes < 60 ? minutes : `${Math.floor(minutes / 60)}:${two(minutes)}`
  return `${start}:${two(seconds)}`
}

/** "15:23 (−0:14)": where she goes and how far that is from the mark, as the
 * two clocks read. Only the time when they read the same. */
export function seekText(to: number, from: number) {
  const second = (milliseconds: number) => Math.floor(milliseconds / 1000)
  const difference = second(to) - second(from)
  if (!difference) return barClock(to)
  const sign = difference < 0 ? '−' : '+'
  return `${barClock(to)} (${sign}${barClock(Math.abs(difference) * 1000)})`
}
