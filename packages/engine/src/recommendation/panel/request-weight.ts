// Pedido ↔ Gosto (#490): how much what the night asks for weighs against
// what each Presente likes. The step's number multiplies every request
// bonus, the film lines of the signals marked `requested` (the Climas and
// the tags asked, and the other sliders' lines): ×2 at the Pedido end,
// ×0.25 at the Gosto end, ×1 at the default. The film's own bonuses (IMDb
// rating, awards, curated lists, critics, group or alone), the utility, the
// Vetos and the Restrições do not change.

import type { Round } from '../signals/Signal.ts'
import type { Slider } from './Slider.ts'

export const requestWeight: Slider<'request'> = { name: 'request' }

/** The multiplier on the round's request bonuses. */
export const requestMultiplier = (round: Round): number =>
  round.panel.get(requestWeight.name) ?? 1
