// Aclamado ↔ Tanto faz (#1007, map #985): how much the film's acclaim
// weighs. The step's number multiplies the film's own bonuses for acclaim,
// the film lines of the signals marked `acclaim` (IMDb rating, awards,
// curated lists) and the critics' score: ×2 at the Aclamado end, ×1 at the
// default, ×0 at Tanto faz. It only reorders: the minimum IMDb rating and
// votes still remove films, and the utility does not change.

import type { Round } from '../signals/Signal.ts'
import type { Slider } from './Slider.ts'

export const acclaim: Slider<'acclaim'> = { name: 'acclaim' }

/** The multiplier on the round's acclaim bonuses. */
export const acclaimMultiplier = (round: Round): number =>
  round.panel.get(acclaim.name) ?? 1
