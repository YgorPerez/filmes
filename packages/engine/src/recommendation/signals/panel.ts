// The Painel's film lines (#481): each slider's, at the number of its
// step, in the panel's order (`panel/index.ts`). Born after the port, so it
// runs last.

import { Effect } from 'effect'
import { SLIDERS } from '../panel/index.ts'
import type { Signal } from './Signal.ts'

export const panel: Signal = {
  module: 'panel',
  requested: true,
  forFilm: (round) =>
    Effect.map(
      Effect.forEach(SLIDERS, (slider) =>
        slider.forFilm === undefined
          ? Effect.succeed([])
          : slider.forFilm(round, round.panel.get(slider.name) ?? 0),
      ),
      (lines) => lines.flat(),
    ),
}
