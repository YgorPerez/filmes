import { ASK_TITLE } from '@filmes/finder/words'

// Where each step of the setup guide stands, for the home (`home-parts.tsx`) and Meu gosto (`person.tsx`). Code, not
// a component: it stays out of the component files, as Fast Refresh needs.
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
export const setupState = (step: Step): 'done' | 'skipped' | 'pending' =>
  step.done ? 'done' : step.skipped ? 'skipped' : 'pending'

/** She has a Nota, or an import made Meu gosto done (#1109). */
const hasNotas = (setup: Setup) =>
  setup.ratings > 0 || setup.steps.some((s) => s.step === 'taste' && s.done)

/** The steps the home shows: the connector waits for her Notas (#1109). */
export const homeSteps = <K extends string>(setup: Setup<K>): GuideStep[] =>
  guideSteps(setup).filter((s) => s.step === 'taste' || hasNotas(setup))

/** Before her first Nota, with Meu gosto pending: show the guide
 * above the shelves (#1109). */
export const isFirstVisit = (setup: Setup) =>
  !hasNotas(setup) &&
  homeSteps(setup).some(
    (s) => s.step === 'taste' && setupState(s) === 'pending',
  )

/** A step she skipped and has not done: Meu gosto resumes it from here
 * once the home has no guide. */
export const isSkipped = (step: Step) => setupState(step) === 'skipped'

/** "Você e Teo", "Você, Teo e Ana". */
const together = (names: readonly string[]) =>
  names.length < 2
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`

export const HOME = {
  request: ASK_TITLE,
  ask: 'O que vai ser hoje?',
  tonight: {
    title: 'Sessão de hoje',
    people: (names: readonly string[]) => together(names),
    films: 'Títulos da Sessão',
    back: 'Voltar para a Sessão',
  },
} as const

export const SHELVES = {
  loading: 'Separando os títulos…',
  /** No shelf came because the engine could not
   * rank them now (the log says why). */
  none: 'As Prateleiras não vieram agora. Tente de novo daqui a pouco.',
  /** The way to a shelf's own page (#1479): beside the arrows, and the
   * card the row ends in. */
  seeAll: 'Ver todos',
  seeAllLabel: (title: string) => `Ver todos de ${title}`,
  seeAllCount: (total: number) => `${total} títulos`,
  /** For the screen reader while the row brings more. */
  loadingMore: 'Trazendo mais títulos…',
  moreFailed: 'Não deu para trazer mais títulos.',
}
