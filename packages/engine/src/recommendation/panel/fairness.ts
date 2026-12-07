// Justo com o grupo ↔ Maioria (#1007, map #985): how much the Satisfação
// weighs in a group. The step's number multiplies `[satisfaction] factor`
// of `config/weights.toml` (0.25): ×2 at the Justo end, ×1 at the default,
// ×0 at Maioria, where who is behind weighs as much as everyone else. Only
// the default Regra weighs the Satisfação, so only it moves.

import type { Round } from '../signals/Signal.ts'
import type { Slider } from './Slider.ts'

export const fairness: Slider<'fairness'> = { name: 'fairness' }

/** The multiplier on `[satisfaction] factor`. */
export const fairnessMultiplier = (round: Round): number =>
  round.panel.get(fairness.name) ?? 1
