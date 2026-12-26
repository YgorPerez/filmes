// The rule of the vote's swipe on the phone (#3313, #3482): what a finger that
// went `x` and `y` points from where it touched says, and where the card
// stands for it. Pure, and each a worklet: the card follows the finger on
// Android's own thread, which cannot wait for JavaScript's. What a side
// records is session-view.ts's.
import type { sharedSides } from './session-view.ts'

export type Side = keyof (typeof sharedSides)['vote']

/** How far a drag goes to say which side it goes to, in points. */
const SHOWS = 8

/** How far a drag goes to answer. */
const LINE = 48

/** How far it goes for the colour to be whole. */
const REACH = 2 * LINE

/** How far a card leaves the screen, and leans by then, in degrees. */
const AWAY = 720
const LEAN = 24

/** How long it takes to: the next one waits for it. */
export const LEAVES = 260

/** The way a drag goes, along the axis it moved most, how near it is to its
 * end, from 0 to 1, and whether letting go here answers. */
export function swipeOf(
  x: number,
  y: number,
): { side: Side | undefined; near: number; answers: boolean } {
  'worklet'
  const across = Math.abs(x) > Math.abs(y)
  const far = Math.max(Math.abs(x), Math.abs(y))
  const way = across ? (x > 0 ? 'right' : 'left') : y < 0 ? 'up' : 'down'
  return {
    side: far > SHOWS ? way : undefined,
    near: Math.min(1, far / REACH),
    answers: far >= LINE,
  }
}

/** What a drag ends in: the side it answers, or `short` of the line. One the
 * phone took away (`canceled`) is neither. */
export function letGo(
  x: number,
  y: number,
  canceled: boolean,
): { side: Side | undefined; short: boolean } {
  'worklet'
  const { side, answers } = swipeOf(x, y)
  const answered = answers && !canceled
  return {
    side: answered ? side : undefined,
    short: !answers && !canceled,
  }
}

/** Where the card stands for a drag. `still`, the phone asks for less motion:
 * the card goes with the finger and does nothing of its own. */
export function draggedCard(x: number, y: number, still: boolean) {
  'worklet'
  return { x, y, tilt: still ? 0 : (x / AWAY) * LEAN }
}

/** Where a card that leaves by `side` goes, along that side's axis; along the
 * other it stays where the finger left it. */
export function exitBy(side: Side): { axis: 'x' | 'y'; to: number } {
  return {
    axis: side === 'left' || side === 'right' ? 'x' : 'y',
    to: side === 'right' || side === 'down' ? AWAY : -AWAY,
  }
}

/** The card under it comes up as the first one goes. */
export function behindScale(near: number, still: boolean) {
  'worklet'
  return still ? 1 : 0.94 + 0.06 * near
}

/** And so does the round button of its side. */
export function faceScale(near: number, still: boolean) {
  'worklet'
  return still ? 1 : 1 + 0.18 * near
}
