// The rule of a drag on a player's bar (#3762, spec #3758): what it says, and
// when the thumb holds at the mark, the place she was at when the drag began.
// The site's bar, the Android player and the TV's remote follow it, held to
// seek-drag-golden.json. Its distances are on the screen, in CSS pixels or dp.

/** The thumb holds this near the mark. */
const HOLD = 8
/** The finger has left the mark, or the hold, beyond this. */
const LEAVE = 16

export type SeekDrag = {
  /** The finger has been away from the mark: near it, the thumb may hold. */
  away: boolean
  /** The thumb is at the mark, and letting go does not seek. */
  held: boolean
}

/** One more place of the finger, `distance` from the mark; the press is the
 * first, with no `before`. */
export function seekDrag(distance: number, before?: SeekDrag): SeekDrag {
  const far = Math.abs(distance)
  if (far > LEAVE) return { away: true, held: false }
  if (!before?.away) return { away: false, held: false }
  return { away: true, held: before.held || far <= HOLD }
}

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
