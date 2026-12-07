// The sliders of the Painel [panel] (#481), in the order the panel shows
// them. A new slider is a new file in this folder exporting a `Slider`,
// added here, with its table in `config/panel.toml`.

import { acclaim } from './acclaim.ts'
import { discovery } from './discovery.ts'
import { era } from './era.ts'
import { fairness } from './fairness.ts'
import { popularity } from './popularity.ts'
import { requestWeight } from './request-weight.ts'
import { tone } from './tone.ts'
import { variety } from './variety.ts'

export const SLIDERS = [
  popularity,
  tone,
  era,
  requestWeight,
  acclaim,
  fairness,
  discovery,
  variety,
] as const

/** A slider's name in code, as the request and `panel.toml` say it. */
export type SliderName = (typeof SLIDERS)[number]['name']
