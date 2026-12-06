// A régua [slider] of the Painel [panel] (#481): one file per slider in this
// folder, listed in `index.ts`. Each turns the number of its step (from
// `config/panel.toml`) into a nudge on the order: film lines on the Regra's
// score, or a knob of the ranking. None removes a film, and at the default
// step each ranks as if it were not there.

import type { Mood } from '../moods.ts'
import type { Round, SignalEffect } from '../signals/Signal.ts'

export interface Slider<Name extends string = string> {
  /** The slider's name in code: its table in `panel.toml`. */
  readonly name: Name
  /** The film lines the slider adds at the number of its step. */
  readonly forFilm?: (round: Round, value: number) => SignalEffect
  /** Whether the slider, at the number of its step, pulls to this Clima:
   * the Clima asked as a chip then adds no line of its own (`mood.ts`). */
  readonly pulls?: (value: number, mood: Mood) => boolean
}
