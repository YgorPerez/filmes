// Where each step of the setup guide stands, for the home (`home-parts.tsx`)
// and Meu gosto (`my-start.tsx`). Code, not a component: it stays out of the
// component files, as Fast Refresh needs.
//
// The guide shows two steps (#271): Meu gosto, done by `[rating_percentile]
// min_ratings` Notas (#923) or by an import, and the connector. The engine still keeps a third, the import,
// whose "done" already makes Meu gosto done; the screens leave it out.

/** What this file reads of a step (`SetupStepView`) and of the guide. */
type Step<K extends string = string> = {
  readonly step: K
  readonly done: boolean
  readonly skipped: boolean
}
type Setup<K extends string = string> = {
  readonly steps: readonly Step<K>[]
  /** Her Notas, counted as the Escala counts them (#923). */
  readonly ratings: number
}

/** A step the guide shows. */
export type GuideStep = Step<'taste' | 'connector'>

const shown = <K extends string>(step: Step<K>): step is Step<K> & GuideStep =>
  step.step === 'taste' || step.step === 'connector'

/** The steps the guide shows, in order. */
export const guideSteps = <K extends string>(setup: Setup<K>): GuideStep[] =>
  setup.steps.filter(shown)

/** Done wins over skipped: a step she skipped and did anyway is done. */
export const stateOf = (step: Step): 'done' | 'skipped' | 'pending' =>
  step.done ? 'done' : step.skipped ? 'skipped' : 'pending'

/** She has a Nota, or an import made Meu gosto done (#1109). */
export const hasNotas = (setup: Setup) =>
  setup.ratings > 0 || setup.steps.some((s) => s.step === 'taste' && s.done)

/** The steps the home shows: the connector waits for her Notas (#1109). */
export const homeSteps = <K extends string>(setup: Setup<K>): GuideStep[] =>
  guideSteps(setup).filter((s) => s.step === 'taste' || hasNotas(setup))

/** A step is pending: the home shows the guide. Skipped does not count. */
export const isGuiding = (setup: Setup) =>
  homeSteps(setup).some((s) => stateOf(s) === 'pending')

/** Before her first Nota, with Meu gosto pending: the home is the guide
 * alone, with one call to action (#1109). */
export const isFirstVisit = (setup: Setup) =>
  !hasNotas(setup) &&
  homeSteps(setup).some((s) => s.step === 'taste' && stateOf(s) === 'pending')

/** A step she skipped and has not done: Meu gosto resumes it from here
 * once the home has no guide. */
export const isSkipped = (step: Step) => stateOf(step) === 'skipped'
