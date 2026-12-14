import { useRef, useState, useEffect, type ReactNode } from 'react'
import {
  MOOD_SEAT,
  ONLY_THESE_MOODS,
  DEFAULT_KIND_CHOICE,
  KIND_CHOICES,
  type KindChoice,
} from '#/content/session-request'
import { FilterFields } from './ds/filter-fields'
import {
  nextTriState,
  type FilterState,
  type TriState,
} from './ds/filter-state'
import { TriChip } from './ds/tri-chip'
import { useHydrated } from './mutation-submit'
import { Option } from './ds/option'
import { REQUEST_STEPS } from './request-step-events'
import { Segmented } from './ds/segmented'
import { REQUEST_CHOICES } from './request-draft'
import { SESSIONS } from './session-actions'
import { sessionPrepareSubmit } from '#/content/session-mutations'
import { useRouter } from '@tanstack/react-router'
import { buttonClass } from './ds/button-class'
import { cx } from './ds/cx'
import { Icon } from './ds/icons'
import { FoldRow } from './ds/fold-row'
import {
  STEPS,
  nextOf,
  previousOf,
  type Step,
  type StepScreenId,
} from './request-summary'

// The Clima step of Pedir filme and Editar o pedido (#1580, map #1503):
// one row of Clima chips with three states, a tap puxa (`climas`, the
// order), a second is nada de (`noMoods`), a third back to normal; and,
// once a Clima puxa, the switch "Só esses climas", which makes the Climas
// that puxam `onlyMoods` too. The puxa posts as the checkboxes `climas`
// always did; nada de and só go in the list filters' Clima group
// (`sem-climas`, `so-climas`), so the form sends the fields it sent with
// the two lists. Before the script, each Clima is the plain form's
// three-way seat (`climas~leve`) and the switch a box of its own.

const GROUP = 'moods'

/** The Climas' states as the request starts them: puxa for the asked
 * ones and for a Só de one (an `onlyMoods` Clima not in `moods` comes in
 * puxando), nada de for a Nada de one. */
function startOf(
  moods: readonly string[],
  chosen: readonly string[] | undefined,
  filters: FilterState,
): Record<string, TriState> {
  const asked = new Set(chosen)
  const sides = filters[GROUP] ?? {}
  return Object.fromEntries(
    moods.map((mood) => [
      mood,
      sides[mood] === 'exclude'
        ? 'exclude'
        : asked.has(mood) || sides[mood] === 'include'
          ? 'include'
          : 'none',
    ]),
  )
}

/** The list filters with the Clima group the chips and the switch say:
 * the Climas off the chips (a slider's) stay as they were. */
function filtersWith(
  filters: FilterState,
  moods: readonly string[],
  states: Readonly<Record<string, TriState>>,
  only: boolean,
): FilterState {
  const { [GROUP]: before = {}, ...others } = filters
  const chipped = new Set(moods)
  const kept = Object.fromEntries(
    Object.entries(before).filter(([mood]) => !chipped.has(mood)),
  )
  const sides: Record<string, 'include' | 'exclude'> = { ...kept }
  for (const mood of moods) {
    const state = states[mood]
    if (state === 'exclude') sides[mood] = 'exclude'
    else if (state === 'include' && only) sides[mood] = 'include'
  }
  return Object.keys(sides).length === 0
    ? others
    : { ...others, [GROUP]: sides }
}

export function MoodStep({
  moods,
  chosen,
  filters,
  onFilters,
}: {
  /** The Climas with a chip (`chipMoods`). */
  moods: readonly string[]
  /** The Climas the request asks (`moods`). */
  chosen: readonly string[] | undefined
  /** The list filters, where Só de and Nada de a Clima live. */
  filters: FilterState
  onFilters: (next: FilterState) => void
}) {
  const live = useHydrated()
  const [states, setStates] = useState(() => startOf(moods, chosen, filters))
  const [only, setOnly] = useState(() =>
    Object.values(filters[GROUP] ?? {}).includes('include'),
  )
  const boxes = useRef<Record<string, HTMLInputElement | null>>({})
  const { clima } = REQUEST_STEPS
  const pulled = moods.filter((mood) => states[mood] === 'include')
  const apply = (next: Record<string, TriState>, nextOnly: boolean) => {
    // The puxa's box, as a tap on it: the form hears the change.
    for (const mood of moods) {
      const box = boxes.current[mood]
      if (box && box.checked !== (next[mood] === 'include')) box.click()
    }
    // With no Clima puxando, the switch hides, and goes off.
    const on = nextOnly && moods.some((mood) => next[mood] === 'include')
    setStates(next)
    setOnly(on)
    onFilters(filtersWith(filters, moods, next, on))
  }
  if (!live)
    return (
      <div className="flex flex-col gap-md">
        <FilterFields
          groups={[
            {
              id: GROUP,
              title: clima.chips,
              options: moods.map((mood) => ({ value: mood, label: mood })),
              stateLabel: clima.stateOf,
            },
          ]}
          filters={{
            [GROUP]: Object.fromEntries(
              Object.entries(states).filter(([, s]) => s !== 'none'),
            ) as Record<string, 'include' | 'exclude'>,
          }}
          nameOf={() => MOOD_SEAT}
        />
        <div className="flex flex-wrap gap-sm">
          <Option name={ONLY_THESE_MOODS} defaultChecked={only}>
            {clima.only}
          </Option>
        </div>
      </div>
    )
  return (
    <div className="flex flex-col gap-lg">
      <div
        role="group"
        aria-label={clima.chips}
        className="flex flex-col gap-sm"
      >
        <p className="text-caption text-fg-2">{clima.hint}</p>
        <div className="flex flex-wrap gap-sm">
          {moods.map((mood) => (
            <TriChip
              key={mood}
              label={
                states[mood] === 'exclude'
                  ? clima.stateOf(mood, 'exclude')
                  : mood
              }
              state={states[mood] ?? 'none'}
              strike={false}
              onCycle={() =>
                apply(
                  { ...states, [mood]: nextTriState(states[mood] ?? 'none') },
                  only,
                )
              }
            />
          ))}
        </div>
        {moods.map((mood) => (
          <input
            key={mood}
            ref={(box) => {
              boxes.current[mood] = box
            }}
            type="checkbox"
            name="climas"
            value={mood}
            hidden
            tabIndex={-1}
            defaultChecked={states[mood] === 'include'}
          />
        ))}
      </div>
      {pulled.length > 0 && (
        <button
          type="button"
          role="switch"
          aria-checked={only}
          aria-labelledby="climas-so"
          aria-describedby="climas-so-dica"
          onClick={() => apply(states, !only)}
          className="flex min-h-11 cursor-pointer items-center gap-md self-start rounded-sm text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
        >
          <span
            aria-hidden
            className={`relative inline-block h-[22px] w-[38px] shrink-0 rounded-pill border-(length:--border-width-stroke) transition-colors duration-(--duration-state) ${only ? 'border-ink bg-ink' : 'border-rule bg-surface-2'}`}
          >
            <span
              className={`absolute top-[2px] size-[14px] rounded-pill transition-[left] duration-(--duration-state) ${only ? 'left-[19px] bg-surface' : 'left-[2px] bg-ink-2'}`}
            />
          </span>
          <span className="flex flex-col">
            <span id="climas-so" className="text-control-m text-fg">
              {clima.only}
            </span>
            <span id="climas-so-dica" className="text-caption text-fg-2">
              {clima.onlyHint(pulled)}
            </span>
          </span>
        </button>
      )}
    </div>
  )
}

const KINDS = (Object.keys(KIND_CHOICES) as KindChoice[]).map((value) => ({
  value,
  label: SESSIONS.form.kinds[value],
}))

/** Films or Séries de TV (#512): the whole list is one kind. `fixed`, the
 * kind is the Session's, shown as words: a redo cannot change it. */
export function Kind({
  kind,
  fixed,
}: {
  kind: 'film' | 'show'
  fixed: boolean
}) {
  const { form } = SESSIONS
  const [chosen, setChosen] = useState<KindChoice>(
    kind === 'show' ? 'serie' : DEFAULT_KIND_CHOICE,
  )
  if (fixed)
    return (
      <p>
        <span className="font-semibold">{form.kinds[chosen]}</span>
        <span className="text-caption text-fg-2">
          {' · '}
          {REQUEST_CHOICES.kindFixed}
        </span>
      </p>
    )
  return (
    <Segmented
      label={form.kind}
      name="tipo"
      options={KINDS}
      value={chosen}
      onChange={setChosen}
    />
  )
}

/** A group's title inside the card: a step under a section's. */
export const CHOICE_TITLE = 'font-display text-field-label'

// The screens of Pedir filme step by step (#1480, map #1209): a question
// per screen with "Passo N de 7", the summary after the last, and the way
// between them. The screen lives in the address (`?passo=`), so the
// browser's back goes back one step; in a story or a test, with no router,
// it lives in the page. It needs the JavaScript: before it, the screen the
// page came on is all there is (a deliberate exception, AGENTS.md).

const order = (screen: StepScreenId) =>
  screen === 'resumo' ? STEPS.length : STEPS.indexOf(screen)

/** Where the flow is, and the way to another screen. `asked` is the
 * address's screen (null with none), `start` the one the page opens on. */
export function useStepFlow(asked: StepScreenId | null, start: StepScreenId) {
  const router = useRouter({ warn: false }) as
    | ReturnType<typeof useRouter>
    | undefined
  // Without a router, the screen follows `start` until a step is taken:
  // a draft read once the page is in the browser (#1690) moves it.
  const [local, setLocal] = useState<StepScreenId | null>(asked)
  const screen = router ? (asked ?? start) : (local ?? start)
  const [seen, setSeen] = useState(screen)
  const [direction, setDirection] = useState<'forward' | 'back' | null>(null)
  if (seen !== screen) {
    setDirection(order(screen) < order(seen) ? 'back' : 'forward')
    setSeen(screen)
  }
  const go = (to: StepScreenId) => {
    if (to === screen) return
    setLocal(to)
    if (!router) return
    const params = new URLSearchParams(window.location.search)
    params.set('passo', to)
    void router.navigate({
      href: `${window.location.pathname}?${params.toString()}`,
      resetScroll: true,
    })
  }
  useFocusOnMove(screen)
  return {
    screen,
    direction,
    go,
    next: () => {
      const to = nextOf(screen)
      if (to) go(to)
    },
    back: () => {
      const to = previousOf(screen)
      if (to) go(to)
    },
  }
}

export type StepFlow = ReturnType<typeof useStepFlow>

/** A screen's question takes the focus once she moves to it, so the
 * screen reader starts there; never on the page's first screen. */
function useFocusOnMove(screen: StepScreenId) {
  const first = useRef(true)
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    document.getElementById(titleId(screen))?.focus({ preventScroll: true })
  }, [screen])
}

const titleId = (screen: StepScreenId) => `passo-${screen}-titulo`

/** Where Pedir filme's Resumo posts its form as it opens (#1583). */
export const PREPARE_PATH = '/sessoes/nova/preparar'

/** Each time the Resumo opens, its form goes to the server, which computes
 * the Recomendação its Recomendar would open and writes nothing (#1583):
 * Recomendar then takes that list instead of waiting for one. A step she
 * changed is another request, which the Resumo asks again on its way back.
 * Nothing waits on the answer, and a failure only leaves Recomendar to
 * compute, as before. Leaving the Resumo stops waiting for its answer:
 * the server, which never reads the signal, computes all the same. */
export function usePrepareOnSummary(screen: StepScreenId) {
  useEffect(() => {
    if (screen !== 'resumo') return
    const form = document.getElementById('passo-resumo')?.closest('form')
    if (!form) return
    const controller = new AbortController()
    sessionPrepareSubmit(PREPARE_PATH, new FormData(form), {
      signal: controller.signal,
    }).catch(() => undefined)
    return () => controller.abort()
  }, [screen])
}

/** The place of a screen: seven marks, those done in velvet. */
function Progress({ n }: { n: number }) {
  return (
    <div aria-hidden="true" className="flex gap-1">
      {STEPS.map((step, index) => (
        <span
          key={step}
          className={cx(
            'h-1 flex-1 rounded-pill',
            index < n ? 'bg-brand' : 'bg-line',
          )}
        />
      ))}
    </div>
  )
}

/** A screen's head: its place, the question and the line under it. */
function StepHead({
  screen,
  title,
  lead,
}: {
  screen: StepScreenId
  title: string
  lead?: string
}) {
  const n = screen === 'resumo' ? STEPS.length : STEPS.indexOf(screen) + 1
  return (
    <header className="flex flex-col gap-sm">
      <p className="text-overline text-fg-2">
        {screen === 'resumo'
          ? REQUEST_STEPS.summaryPlace
          : REQUEST_STEPS.place(n, STEPS.length)}
      </p>
      <Progress n={n} />
      <h1
        id={titleId(screen)}
        tabIndex={-1}
        className="mt-xs text-display text-balance font-stretch-condensed focus:outline-none"
      >
        {title}
      </h1>
      {lead && <p className="text-body-m text-pretty text-fg-2">{lead}</p>}
    </header>
  )
}

/** One step's screen: the head and its fields. No "Tanto faz" of its own
 * (#1579): Continuar skips the step, and a second tap takes a chip out.
 * Every screen is in the form at once, the others hidden, so each field
 * posts wherever she is; the one shown comes in with the step's move
 * (`.step-screen`, reduced motion: none). */
export function StepScreen({
  id,
  flow,
  title,
  lead,
  children,
}: {
  id: StepScreenId
  flow: Pick<StepFlow, 'screen' | 'direction'>
  title: string
  lead?: string
  children: ReactNode
}) {
  return (
    <section
      id={`passo-${id}`}
      hidden={flow.screen !== id}
      aria-labelledby={titleId(id)}
      data-direction={flow.direction ?? undefined}
      className="step-screen flex flex-col gap-xl"
    >
      <StepHead screen={id} title={title} lead={lead} />
      {children}
    </section>
  )
}

/** A line of the summary: the step, what she asked or "tanto faz", a
 * button back to its step. */
function SummaryLine({
  step,
  value,
  onGo,
}: {
  step: Step
  value: string | null
  onGo: (step: Step) => void
}) {
  const { steps, summary, any } = REQUEST_STEPS
  return (
    <li>
      <button
        type="button"
        onClick={() => onGo(step)}
        aria-label={summary.change(steps[step].line, value ?? any)}
        className="flex min-h-13 w-full cursor-pointer items-center gap-md px-4 py-3 text-left hover:bg-sunken focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink"
      >
        <span className="w-20 shrink-0 text-meta text-fg-2">
          {steps[step].line}
        </span>
        <span
          className={cx(
            'min-w-0 flex-1 text-pretty',
            value === null ? 'text-fg-2' : 'font-semibold text-fg',
          )}
        >
          {value ?? any.toLowerCase()}
        </span>
        <Icon name="chevronRight" size={20} className="shrink-0 text-fg-2" />
      </button>
    </li>
  )
}

const SUMMARY_LIST =
  'flex flex-col divide-y divide-line overflow-hidden rounded-md border border-line bg-raised'

/** The summary (#1593): first the steps she set, a line each; then
 * `children` ("Salvar como Programa", the edit's words), so they sit above
 * the pinned bar; then the steps left as "tanto faz" folded in one line,
 * "Mais 9 sem escolha". Each line is a button back to its step. */
export function StepSummary({
  lines,
  onGo,
  children,
}: {
  lines: Readonly<Record<Step, string | null>>
  onGo: (step: Step) => void
  children?: ReactNode
}) {
  const set = STEPS.filter((step) => lines[step] !== null)
  const left = STEPS.filter((step) => lines[step] === null)
  return (
    <>
      {set.length > 0 && (
        <ul className={SUMMARY_LIST}>
          {set.map((step) => (
            <SummaryLine
              key={step}
              step={step}
              value={lines[step]}
              onGo={onGo}
            />
          ))}
        </ul>
      )}
      {children}
      {left.length > 0 && (
        <FoldRow summary={REQUEST_STEPS.summary.more(left.length)}>
          <ul className={SUMMARY_LIST}>
            {left.map((step) => (
              <SummaryLine key={step} step={step} value={null} onGo={onGo} />
            ))}
          </ul>
        </FoldRow>
      )}
    </>
  )
}

/** The bar's ways on a step: Recomendar já (the form's submit, as the
 * summary's Recomendar: one way to open the Session) and Continuar, which
 * waits for the JavaScript that moves the steps. */
export function StepNav({
  flow,
  now,
}: {
  flow: Pick<StepFlow, 'screen' | 'next'>
  /** Recomendar já, the form's submit button. */
  now: ReactNode
}) {
  const hydrated = useHydrated()
  return (
    <div className="flex flex-wrap items-center justify-end gap-sm">
      {now}
      <button
        type="button"
        disabled={!hydrated}
        onClick={flow.next}
        className={buttonClass({ variant: 'primary' })}
      >
        {flow.screen === STEPS[STEPS.length - 1]
          ? REQUEST_STEPS.toSummary
          : REQUEST_STEPS.next}
      </button>
    </div>
  )
}

/** The way back of a step's screen, where the page's back link is. */
export function StepBack({ flow }: { flow: Pick<StepFlow, 'back'> }) {
  return (
    <button
      type="button"
      onClick={flow.back}
      className="-ml-2 inline-flex min-h-11 cursor-pointer items-center gap-1 self-start rounded-sm px-2 text-control-m text-brand-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
    >
      <Icon name="back" size={20} />
      {REQUEST_STEPS.back}
    </button>
  )
}
