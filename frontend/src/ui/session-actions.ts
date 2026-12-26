import {
  buttonClass,
  CHOSEN_PRESSED,
  PRESSED_PILL,
  type ButtonSize,
  type ButtonVariant,
} from './ds/button-class'
import { ASK_TITLE } from '@filmes/finder/words'
import { cx } from './ds/cx'

export type ControlValues =
  | [string, string][]
  | Record<string, string | number | undefined | null | readonly string[]>

/** Collect a custom control's current value with the native controls, including
 * when a preview reads the form. React removes the listener on unmount. */
export const controlValues =
  (values: ControlValues | (() => ControlValues)) =>
  (element: HTMLElement | null) => {
    const form = element?.closest('form')
    if (!element || !form) return
    const add = ({ formData }: FormDataEvent) => {
      if (element.closest('fieldset[disabled]')) return
      const data = typeof values === 'function' ? values() : values
      for (const [name, value] of Array.isArray(data)
        ? data
        : Object.entries(data)) {
        if (value == null) continue
        if (typeof value === 'object')
          for (const entry of value) formData.append(name, entry)
        else formData.append(name, String(value))
      }
    }
    form.addEventListener('formdata', add)
    return () => form.removeEventListener('formdata', add)
  }

// The Hoje screens' buttons in the Sala de cinema (#991, DESIGN.md
// Buttons), under the names the screens already used: `primary` and `big`
// are the screen's one velvet button (`big` the whole width, 52px);
// `option` is every other action, secondary, and reads as chosen when
// pressed (`aria-pressed`: the one chosen look of `ds/chosen.ts`, the
// velvet outline on the light velvet, in bold, #1215, #1350; never only the colour, since the screen reader
// hears "pressionado"); `commit` is the
// decisive step of a form when the velvet is taken, the secondary in bold;
// `link` is the quiet one, with no inline padding, so its words line up
// with the column's edge on their own row (#1462). A `className` passed in replaces the classes it
// conflicts with.

export type SessionButtonVariant =
  | 'primary'
  | 'big'
  | 'option'
  | 'commit'
  | 'link'
  | 'toggle'
  | 'toggle-compact'
  | 'toggle-subtle'
  | 'opener'
  | 'send'
  | 'skip'
  | 'tool'

const PRESSED_OPTION = `aria-pressed:border-2 ${CHOSEN_PRESSED}`

/** The room's button each name stands for, and what it adds. */
const LOOKS: Record<
  SessionButtonVariant,
  { variant?: ButtonVariant; size?: ButtonSize; adds?: string }
> = {
  primary: {},
  big: { size: 'lg' },
  option: {
    variant: 'secondary',
    adds: PRESSED_OPTION,
  },
  commit: { variant: 'secondary', adds: 'font-bold' },
  link: { variant: 'quiet', adds: 'justify-start px-0' },
  // An option with its ✓ before the word, the same width pressed or not.
  toggle: {
    variant: 'secondary',
    adds: cx(PRESSED_OPTION, 'gap-2', PRESSED_PILL),
  },
  // The Trocar and Já vi row's tighter pill: 16px a side, and pressed 8px a side around the smaller ✓ and its gap, so
  // the ✓ and the word never touch the outline (#272, #277, #1093, #1238).
  'toggle-compact': {
    variant: 'secondary',
    adds: cx(PRESSED_OPTION, 'gap-0.5 px-4 aria-pressed:px-2'),
  },
  // The same on a card: no fill, small words.
  'toggle-subtle': {
    variant: 'secondary',
    adds: cx(
      PRESSED_OPTION,
      'gap-0.5 border-line bg-transparent px-4 text-control-s aria-pressed:px-2',
    ),
  },
  // "Já vi ▾" (#1409): chosen by `data-chosen`, since it opens a sheet and is not pressed.
  opener: {
    variant: 'secondary',
    adds: 'gap-1.5 border-line bg-transparent px-3.5 text-control-s data-chosen:border-brand data-chosen:bg-brand-tint data-chosen:font-bold data-chosen:text-fg',
  },
  // The Cartaz's Enviar: outlined and at full ink while there is nothing to send.
  send: {
    adds: 'disabled:border-(length:--border-width-stroke) disabled:border-line-strong disabled:bg-sunken disabled:text-fg-2 disabled:opacity-100',
  },
  // The quiet one beside other words, not on its own row.
  skip: { variant: 'quiet', adds: 'justify-start px-2' },
  // The vote's bar: quiet, in ink, with its icon.
  tool: { variant: 'quiet', adds: 'justify-start gap-1.5 px-2 text-fg' },
}

/** The `Button` props of a name, for `SessionButton`. */
export function sessionLook(
  name: SessionButtonVariant = 'primary',
  className?: string,
) {
  const { adds, ...look } = LOOKS[name]
  return { ...look, className: cx('disabled:opacity-60', adds, className) }
}

/** Its classes, for a link that looks like one. */
export function buttonVariants({
  variant,
  className,
}: { variant?: SessionButtonVariant; className?: string } = {}) {
  return buttonClass(sessionLook(variant, className))
}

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
