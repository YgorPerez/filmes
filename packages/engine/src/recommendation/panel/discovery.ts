// Conhecido do gosto ↔ Descoberta (#488): the share of the list that goes
// to Apostas (`bet.ts`), never a filter. Off the default step, the bottom
// `round(share × count)` places are Aposta places; at the default step the
// one Aposta of `[bet] position` holds, as before the panel. The places are
// read by `recommend.ts` (`betPlaces`); the slider adds no film line.

import type { Slider } from './Slider.ts'

export const discovery: Slider<'discovery'> = { name: 'discovery' }

/** The Aposta places of a list of `count` films: `share` of them from the
 * bottom, or `[bet] position` alone at the default step (`share`
 * undefined). A position of 0 turns the Aposta off at the default step. */
export const betPlaces = (
  count: number,
  position: number,
  share: number | undefined,
): ReadonlyArray<number> => {
  if (share === undefined)
    return position > 0 && count >= position ? [position] : []
  const slots = Math.min(Math.round(share * count), count)
  return Array.from({ length: slots }, (_, i) => count - slots + 1 + i)
}
