// Painel [panel] in words (#501): "mais desconhecido", "um clássico", "bem
// pesado", "me surpreenda" put a slider on a step. `[panel.<slider>]` of
// the vocabulary gives each step its phrases, for the sliders of
// `panelSliders()` only; the label is the slider's and the step's, from
// `panel.toml`. A phrase after a negation in its clause ("nada clássico")
// is not read: which end the Dono means is not said. The Climas' own words
// stay theirs: "desconhecido" alone is the Clima desconhecido, the alias of
// step 4 (#481), and "leve" the Clima leve, a chip the slider is not (#484).

import { Effect, Schema } from 'effect'
import {
  panelSliders,
  type PanelStepNumber,
} from '../../recommendation/panel.ts'
import { engineError } from '../../runtime/EngineError.ts'
import { longestOf, makeReader, scan, type ReadFields } from '../reader.ts'
import { phraseOf, type Phrase } from '../words.ts'
import { denied } from './moods.ts'

/** `[panel]`: per slider, per step (1 to 5), its phrases. */
const PanelWords = Schema.Record(
  Schema.String,
  Schema.Record(Schema.String, Schema.Array(Schema.String)),
)

const refuse = (why: string) =>
  engineError('invalid_config', `request_reading.toml [panel]: ${why}`)

export const panelReader = makeReader({
  field: 'panel',
  section: 'panel',
  vocabulary: PanelWords,
  read: (words, vocabulary, context) =>
    Effect.gen(function* () {
      const sliders = yield* panelSliders
      const table: Array<
        readonly [Phrase, { request: ReadFields; label: string }]
      > = []
      for (const [name, steps] of Object.entries(vocabulary)) {
        const slider = sliders.find((s) => s.name === name)
        if (slider === undefined)
          return yield* refuse(`a régua '${name}' não está no Painel`)
        for (const [key, phrases] of Object.entries(steps)) {
          const step = slider.steps.find((s) => String(s.step) === key)
          if (step === undefined)
            return yield* refuse(
              `a régua '${name}' vai de 1 a ${slider.steps.length}, não ${key}`,
            )
          const found = {
            request: {
              panel: { [name]: step.step as PanelStepNumber },
            } as ReadFields,
            label: `${slider.label}: ${step.label}`,
          }
          for (const phrase of phrases) table.push([phraseOf(phrase), found])
        }
      }
      return scan(words, (i) => {
        if (denied(words, i, context.negations)) return undefined
        const best = longestOf(words, i, table)
        return best && { start: i, end: i + best.length, found: best.value }
      })
    }),
})
