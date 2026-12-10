import type { Vote } from './vote-swipe'

// The colour of each side of the swipe (#1340, DESIGN.md "Os quatro lados
// do swipe"): the screen's tint, the card's stamp and the lit button of
// that side wear it. Nunca mais leaves like a não, so it wears the não's.
// The classes are written whole, for Tailwind to find them.

/** One side's colour as a fill (`fill`) and as text on it (`on`). */
type Side = { fill: string; on: string }

export const SIDE: Readonly<Record<Vote, Side>> = {
  no: { fill: 'bg-swipe-no', on: 'text-on-swipe-no' },
  never: { fill: 'bg-swipe-no', on: 'text-on-swipe-no' },
  yes: { fill: 'bg-swipe-yes', on: 'text-on-swipe-yes' },
  like: { fill: 'bg-swipe-like', on: 'text-on-swipe-like' },
  dislike: { fill: 'bg-swipe-dislike', on: 'text-on-swipe-dislike' },
}
