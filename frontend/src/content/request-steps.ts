/** The steps, in order; the summary comes after the last. */
export const STEPS = [
  'quem',
  'tipo',
  'clima',
  'parecido',
  'tempo',
  'onde',
  'limites',
  'genero',
  'origem',
  'tags',
  'painel',
  'grupo',
] as const

export type Step = (typeof STEPS)[number]

/** A screen of the flow: a step, or the summary. */
export type StepScreenId = Step | 'resumo'

export const isStepScreen = (value: unknown): value is StepScreenId =>
  value === 'resumo' || STEPS.includes(value as Step)
