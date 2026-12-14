import { Effect, Schema } from 'effect'
import { nameAt, personFound } from '../names.ts'
import {
  makeReader,
  Phrases,
  scan,
  flagReader,
  longestOf,
  type ReadFields,
  type Reader,
} from '../reader.ts'
import { phrasesOf, phraseOf, type Phrase } from '../words.ts'
import {
  panelSliders,
  type PanelStepNumber,
} from '../../recommendation/panel.ts'
import { engineError } from '../../runtime/EngineError.ts'
import { denied } from './moods.ts'
import { presets } from '../../recommendation/programs.ts'

// The Regra "de": "pelo gosto da Iara" orders by her taste, and she is a
// Presente too, as the Regra asks.

export const byReader = makeReader({
  field: 'by',
  section: 'by',
  vocabulary: Phrases,
  read: (words, { phrases }, context) => {
    const table = phrasesOf(phrases)
    return Effect.succeed(
      scan(words, (i) => {
        const length = words.longest(i, table)
        const name = length > 0 ? nameAt(words, i + length, context) : undefined
        return (
          name && {
            start: i,
            end: name.end,
            found: personFound(name.people, ({ slug, name: label }) => ({
              request: { rule: 'by', by: slug, attendees: [slug] },
              label: `pelo gosto de ${label}`,
            })),
          }
        )
      }),
    )
  },
})

// The kind of title: "série", "seriado", "uma série pra começar" ask for
// Séries de TV (#512). Films are the default, so no words ask for them.

export const kindReader = flagReader(
  'kind',
  'kind',
  { kind: 'show' },
  'Série de TV',
)

// Painel [panel] in words (#501): "mais desconhecido", "um clássico", "bem
// pesado", "me surpreenda" put a slider on a step. `[panel.<slider>]` of
// the vocabulary gives each step its phrases, for the sliders of
// `panelSliders()` only; the label is the slider's and the step's, from
// `panel.toml`. A phrase after a negation in its clause ("nada clássico")
// is not read: which end the Dono means is not said. The Climas' own words
// stay theirs: "desconhecido" alone is the Clima desconhecido, the alias of
// step 4 (#481), and "leve" the Clima leve, a chip the slider is not (#484).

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

// Programa: a name of `presets.toml` ("Encontro", "noite com as crianças")
// is its Climas and Restrições, the same as its chip on Nova Sessão (#402);
// so is a name of the Dono's own Programas (#634), which only she sees.
// A longer name wins over the words in it: "noite com as crianças" is the
// Programa, not only the child.

/** How a Programa reads on the page. */
const presetLabel = (name: string) => `Programa: ${name}`

export const presetReader: Reader = {
  field: 'preset',
  open: false,
  read: (words, _file, context) =>
    Effect.gen(function* () {
      const listed = yield* presets({ viewer: context.owner?.slug ?? null })
      const table = listed.map(
        (preset) =>
          [phraseOf(preset.name), preset] as readonly [Phrase, typeof preset],
      )
      return scan(words, (i) => {
        const best = longestOf(words, i, table)
        return (
          best && {
            start: i,
            end: i + best.length,
            found: {
              request: best.value.fields,
              label: presetLabel(best.value.name),
            },
          }
        )
      })
    }),
}
