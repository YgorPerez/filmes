// The Painel [panel] (#481, map #455): sliders of 5 steps that nudge the
// order, never remove a film. `config/panel.toml` gives each slider its
// steps (the label and the number the engine uses) and its default step;
// what each number does is its file in `panel/`. The request asks for a
// step per slider (1 to 5), and the Session keeps only the steps off the
// default.

import { Effect, Schema } from 'effect'
import { Environment } from '../runtime/Environment.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { SLIDERS, type SliderName } from './panel/index.ts'

export type { SliderName } from './panel/index.ts'

export type PanelStepNumber = 1 | 2 | 3 | 4 | 5

/** The panel a request asks for: a step per slider, the rest at the
 * default. */
export type Panel = Readonly<Partial<Record<SliderName, PanelStepNumber>>>

export interface PanelStep {
  readonly step: PanelStepNumber
  readonly label: string
  /** The number the engine uses at this step. */
  readonly value: number
}

export interface PanelSlider {
  readonly name: SliderName
  /** The name on screen, with both ends. */
  readonly label: string
  readonly defaultStep: PanelStepNumber
  /** From the left end to the right. */
  readonly steps: ReadonlyArray<PanelStep>
}

const STEPS = 5

/** Sliders the Painel had and lost: a version, a Programa or a Casa that
 * kept a step of one reads it as the default. Parecidos entre si ↔
 * Variados went with the Diversidade (#998, map #985). */
const RETIRED: ReadonlySet<string> = new Set(['variety'])

/** `panel` without the steps of retired sliders. */
export const withoutRetired = <P extends Readonly<Record<string, unknown>>>(
  panel: P,
): P =>
  Object.fromEntries(
    Object.entries(panel).filter(([name]) => !RETIRED.has(name)),
  ) as P

const PanelToml = Schema.Record(
  Schema.String,
  Schema.Struct({
    label: Schema.String,
    default: Schema.Int,
    steps: Schema.Array(
      Schema.Struct({ label: Schema.String, value: Schema.Finite }),
    ),
  }),
)

const isStep = (value: unknown): value is PanelStepNumber =>
  typeof value === 'number' &&
  Number.isInteger(value) &&
  value >= 1 &&
  value <= STEPS

const refuse = (why: string) =>
  engineError('invalid_config', `panel.toml: ${why}`)

/** Every slider, in the panel's order, as `panel.toml` gives it. A slider
 * without its table, a table of no slider or a slider without 5 steps is
 * `invalid_config`. */
export const panelSliders: Effect.Effect<
  ReadonlyArray<PanelSlider>,
  EngineError,
  Environment
> = Effect.gen(function* () {
  const table = yield* (yield* Environment).readConfig('panel', PanelToml)
  const names: ReadonlyArray<string> = SLIDERS.map((s) => s.name)
  for (const name of Object.keys(table))
    if (!names.includes(name))
      return yield* refuse(`a régua '${name}' não existe no motor`)
  const sliders: PanelSlider[] = []
  for (const { name } of SLIDERS) {
    const slider = table[name]
    if (slider === undefined) return yield* refuse(`falta a régua '${name}'`)
    if (slider.steps.length !== STEPS)
      return yield* refuse(`a régua '${name}' precisa de ${STEPS} passos`)
    if (!isStep(slider.default))
      return yield* refuse(`o passo padrão de '${name}' vai de 1 a ${STEPS}`)
    sliders.push({
      name,
      label: slider.label,
      defaultStep: slider.default,
      steps: slider.steps.map((s, i) => ({
        step: (i + 1) as PanelStepNumber,
        label: s.label,
        value: s.value,
      })),
    })
  }
  return sliders
})

/** The panel asked for, checked: `invalid_usage` on a slider the panel does
 * not have or a step outside 1 to 5; a retired slider's step is dropped,
 * so what was kept before it went reads as the default. Gives the steps
 * off the default
 * (what the Session keeps) and every slider's number. */
export const resolvePanel = (
  asked: Readonly<Record<string, unknown>> | undefined,
): Effect.Effect<
  {
    readonly steps: Panel
    readonly values: ReadonlyMap<SliderName, number>
  },
  EngineError,
  Environment
> =>
  Effect.gen(function* () {
    const sliders = yield* panelSliders
    const known = withoutRetired(asked ?? {})
    for (const [name, step] of Object.entries(known)) {
      if (!sliders.some((s) => s.name === name))
        return yield* engineError(
          'invalid_usage',
          `o Painel não tem a régua '${name}'. As réguas são ${sliders.map((s) => s.name).join(', ')}.`,
        )
      if (!isStep(step))
        return yield* engineError(
          'invalid_usage',
          `a régua '${name}' vai de 1 a ${STEPS}, não ${String(step)}`,
        )
    }
    const steps: Partial<Record<SliderName, PanelStepNumber>> = {}
    const values = new Map<SliderName, number>()
    for (const slider of sliders) {
      const step =
        (known[slider.name] as PanelStepNumber | undefined) ??
        slider.defaultStep
      if (step !== slider.defaultStep) steps[slider.name] = step
      values.set(slider.name, slider.steps[step - 1]?.value ?? 0)
    }
    return { steps, values }
  })
