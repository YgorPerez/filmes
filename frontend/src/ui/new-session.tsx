import { SESSION_PARAMS, fieldsOf, listStateOf } from '#/content/gallery-search'
import {
  type SessionRequestForm,
  draftOf,
  PRESENT_CHILD,
  PRESENT_CHILD_SHOWN,
  DEFAULT_SERIES_ORDER_CHOICE,
  RULE_CHOICES,
  SERIES_ORDER_CHOICES,
  READ_SENTENCE,
  readSessionContext,
  UNSEEN_SHOWN,
  isSessionRequestRefusal,
  type SessionRequestRefusal,
  fillFromHousehold,
  MOOD_SEAT,
  ONLY_THESE_MOODS,
  DEFAULT_KIND_CHOICE,
  KIND_CHOICES,
  type KindChoice,
  MIN_RATINGS,
  SESSION_AGE_RATINGS,
  SESSION_OFFERS,
  panelDefaultField,
  panelField,
  type SessionOffer,
  MAX_CHILD_AGE,
  sessionEditBack,
  sessionEditPath,
  type SessionEditRefusal,
} from '#/content/session-request'
import {
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type RefObject,
  useState,
  useCallback,
  useEffectEvent,
  useId,
  type FormEvent,
  type ReactNode,
} from 'react'
import { useHydrated, MutationForm, ValidatedForm } from './post-form'
import {
  useMutationSubmit,
  refusalOn,
  useRefusalInPlace,
  useMarkedAtHydration,
} from './mutation-submit'
import {
  type StepScreenId,
  ADJUST_IDS,
  presentOf,
  requestOf,
  type NightExtras,
  ORIGIN_GROUPS,
  STEPS,
  refusalStep,
  stepLines,
  isStepScreen,
  REQUEST_STEPS,
  stepEnter,
  clearRequestDraft,
  controlsOf,
  mergeRequestDraft,
  parseRequestDraft,
  requestDraftAt,
  requestDraftRevision,
  restoreControls,
  saveRequestDraft,
  subscribeRequestDraft,
  requestDraftClears,
  storedRequestDraft,
  startingTags,
  tagsSummary,
  TAG_PICKER,
  oursOpen,
  listSizeOf,
  withListSize,
  movedSteps,
  presetSummary,
  presetHolds,
  sessionListState,
  type ChildPerson,
  type YoungestChild,
  youngestPresent,
  nextOf,
  previousOf,
  type Step,
  REQUEST_CHOICES,
  minutesOf,
  timeOf,
  GROUP_PICK,
  withListsOf,
} from './request-summary'
import { controlValues, buttonVariants } from './session-actions'
import { PROGRAMS, SESSIONS, spoken, SESSION_EDIT } from './billboard-lines'
import { Option, MarkText, OptionHint } from './ds/option'
import {
  SelectField,
  Alert,
  PostFailed,
  Item,
  Submit,
  ActionTextField,
} from './person-parts'
import { AppLink, BusyLabel } from './ds/button'
import {
  sessionRequestSubmit,
  sessionPrepareSubmit,
  sessionEditSubmit,
} from '#/content/session-mutations'
import type { StaleSession, PanelSlider } from '@filmes/engine'
import { similarParam } from '#/content/catalog-search'
import type { SearchAnswer, OnlyOursChoice } from '#/platform/people'
import type { FormFilled } from '#/platform/operations'
import type {
  PageReading,
  NewSessionDraft,
  RequestOptions,
  TodaySession,
  SessionPreset,
} from '#/platform/sessions'
import { searchTagsFor } from '#/content/gallery'
import { seedLoaders } from '#/content/people'
import { clockTime } from './dates'
import {
  usePanel,
  AdjustSection,
  FilterGroups,
  useRequestFilters,
  type RequestFilters,
  SeedGrid,
  useSeedGrid,
  TagPicker,
  SliderRow,
} from './adjust'
import { type Learned, knownLabelIn, listGroups } from './gallery-query'
import { useLearned } from './list-filters'
import { RatingElsewhere, SeenAndRating } from './seen-and-rating'
import { chipMoods } from './household-settings'
import { HouseholdChips, OnlyOurs } from './film-list'
import { SessionFrame, SessionCover } from './session-frame'
import { SaveProgram } from './household'
import { askPhoneSwipe } from './vote-sides'
import { InlineIcon, Icon } from './ds/icons'
import { AttendeeOptions, type PersonAdded, useRedoing } from './session-link'
import {
  ChosenFilms,
  PickFilm,
  SessionFilmLookup,
  type ChosenFilm,
} from './film-lookup'
import { StepCount, StaleLine } from './preset-fields-form'
import { FilterFields } from './ds/filter-fields'
import {
  nextTriState,
  type FilterState,
  type TriState,
} from './ds/filter-state'
import { TriChip } from './ds/chip'
import { Segmented } from './ds/segmented'
import { useRouter } from '@tanstack/react-router'
import { buttonClass, CHOICE_PILL } from './ds/button-class'
import { cx } from './ds/cx'
import { FoldRow } from './ds/fold-row'
import { flushSync } from 'react-dom'
import { Select } from './ds/field'
import { groupPickSubmit } from '#/content/session-link'
import type { PairwisePage, PickGroup } from '#/platform/session-votes'
import { Alert as GroupPickAlert } from './ds/notice'
import type { PairwiseLink } from './nominate'
import type { SessionEditPage } from '#/platform/households'

// The Clima step of Pedir filme and Editar o pedido (#1580, map #1503): one row of Clima chips with three states, a
// tap puxa (`climas`, the order), a second is nada de (`noMoods`), a third back to normal; and, once a Clima puxa,
// the switch "Só esses climas", which makes the Climas that puxam `onlyMoods` too. The puxa posts as the checkboxes
// `climas` always did; nada de and só go in the list filters' Clima group (`sem-climas`, `so-climas`), so the form
// sends the fields it sent with the two lists. Before the script, each Clima is the plain form's three-way seat
// (`climas~leve`) and the switch a box of its own.

const GROUP = 'moods'

/** The Climas' states as the request starts them: puxa for the asked
 * ones and for a Só de one (an `onlyMoods` Clima not in `moods` comes in
 * puxando), nada de for a Nada de one. */
function requestFieldsStartOf(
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

function MoodStep({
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
  const [states, setStates] = useState(() =>
    requestFieldsStartOf(moods, chosen, filters),
  )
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
function Kind({ kind, fixed }: { kind: 'film' | 'show'; fixed: boolean }) {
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
const CHOICE_TITLE = 'font-display text-field-label'

// The screens of Pedir filme step by step (#1480, map #1209): a question per screen with "Passo N de 7", the summary
// after the last, and the way between them. The screen lives in the address (`?passo=`), so the browser's back goes
// back one step; in a story or a test, with no router, it lives in the page. It needs the JavaScript: before it, the
// screen the page came on is all there is (a deliberate exception, AGENTS.md).

const order = (screen: StepScreenId) =>
  screen === 'resumo' ? STEPS.length : STEPS.indexOf(screen)

/** Where the flow is, and the way to another screen. `asked` is the
 * address's screen (null with none), `start` the one the page opens on. */
function useStepFlow(asked: StepScreenId | null, start: StepScreenId) {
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
const PREPARE_PATH = '/sessoes/nova/preparar'

/** Each time the Resumo opens, its form goes to the server, which computes
 * the Recomendação its Recomendar would open and writes nothing (#1583):
 * Recomendar then takes that list instead of waiting for one. A step she
 * changed is another request, which the Resumo asks again on its way back.
 * Nothing waits on the answer, and a failure only leaves Recomendar to
 * compute, as before. Leaving the Resumo stops waiting for its answer:
 * the server, which never reads the signal, computes all the same. */
function usePrepareOnSummary(screen: StepScreenId) {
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
function StepScreen({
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
function StepSummary({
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
function StepNav({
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
          : flow.screen === 'quem'
            ? 'Ajustar pedido'
            : REQUEST_STEPS.next}
      </button>
    </div>
  )
}

/** The way back of a step's screen, where the page's back link is. */
function StepBack({ flow }: { flow: Pick<StepFlow, 'back'> }) {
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

type Asked = Partial<SessionRequestForm>
const grid = 'grid grid-cols-1 gap-lg sm:grid-cols-2'
const requestFieldsPills = 'flex flex-wrap gap-sm'
const inputValue = (value: number | string | undefined) =>
  value === undefined ? undefined : String(value)

/** The maximum's common answers (#1043): a tap fills the minutes, so a
 * phone in one hand never types "120". A second tap on the chip pressed
 * empties the field (#1579). */
const DURATION_CHIPS: readonly { minutes: string; label: string }[] = [
  { minutes: '90', label: '1h30' },
  { minutes: '120', label: '2h' },
  { minutes: '150', label: '2h30' },
]

/** Writes a value into a field as a typing would: the form's `onChange`
 * (the bar by Recomendar) hears it. */
const fill = (input: HTMLInputElement, value: string) => {
  Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    'value',
  )?.set?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

/** A chip of the duration: pressed, with its ✓. */
function TimeChip({
  pressed,
  onClick,
  children,
}: {
  pressed: boolean
  onClick: () => void
  children: string
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={CHOICE_PILL}
    >
      {pressed && <InlineIcon name="check" className="size-4 shrink-0" />}
      <MarkText>{children}</MarkText>
    </button>
  )
}

/** The duration's chips: the common answers, then "outra". `pressed` is
 * the minutes of the chip pressed; null, "outra" is, and it says its
 * time (`other`, "1h40") once it has one (#1353). */
function TimeChips({
  pressed,
  other,
  onChip,
  onOther,
}: {
  pressed: string | null
  other: string | null
  onChip: (minutes: string) => void
  onOther: () => void
}) {
  return (
    <div className="flex flex-wrap gap-sm">
      {DURATION_CHIPS.map((chip) => (
        <TimeChip
          key={chip.label}
          pressed={pressed === chip.minutes}
          onClick={() => onChip(chip.minutes)}
        >
          {chip.label}
        </TimeChip>
      ))}
      <TimeChip pressed={pressed === null} onClick={onOther}>
        {(pressed === null && other) || SESSIONS.form.durationOtherChip}
      </TimeChip>
    </div>
  )
}

/** "Quanto tempo vocês têm?", the last group of the request's card
 * (#1166): chips for the maximum, and "outra", which opens the minutes
 * field in place (#1157); the field is all there is before the JavaScript,
 * and comes open with a time no chip says. The minimum is under it. */
/** The minutes of "Quanto tempo vocês têm?": the chip's or the field's.
 * The field says the time as the chips do ("1h40", #1424); a hidden field
 * posts its minutes, and says so to the form's listeners. */
function useMinutes(maxDuration: Parameters<typeof inputValue>[0]) {
  const field = useRef<HTMLInputElement>(null)

  const [minutes, setMinutes] = useState(() => inputValue(maxDuration) ?? '')
  const typed = () => {
    const text = field.current?.value ?? ''
    const said = minutesOf(text)
    const next = said === null ? text.trim() : String(said)
    setMinutes(next)
  }
  return { field, minutes, typed }
}

/** The field of "outra": minutes before the JavaScript, then the time
 * as the chips say it, with the hidden field that posts its minutes. */
function OtherDuration({
  live,
  shown,
  maxDuration,
  minutes,
  fieldRef,

  onTyped,
}: {
  live: boolean
  shown: boolean
  maxDuration: Parameters<typeof inputValue>[0]
  minutes: string
  fieldRef: RefObject<HTMLInputElement | null>

  onTyped: () => void
}) {
  const { form } = SESSIONS
  return (
    <>
      <div
        ref={
          live
            ? (node) =>
                controlValues(() => {
                  const text = node?.querySelector('input')?.value ?? ''
                  return { duracao: minutesOf(text) ?? text.trim() }
                })(node)
            : undefined
        }
        hidden={!shown}
        className={grid}
      >
        <ActionTextField
          key={live ? 'time' : 'minutes'}
          name="duracao"
          type={live ? 'text' : 'number'}
          posted={!live}
          min={live ? undefined : 1}
          label={live ? form.durationOther : form.duration}
          hint={live ? form.durationTyped : form.durationHint}
          defaultValue={
            live
              ? (timeOf(Number(minutes)) ?? minutes)
              : inputValue(maxDuration)
          }
          inputRef={fieldRef}
          onInput={live ? onTyped : undefined}
        />
      </div>
    </>
  )
}

type DurationProps = {
  maxDuration: Parameters<typeof inputValue>[0]
  /** The heading that names the group, in place of its own: the Tempo
   * step's question (#1480). */
  labelledBy?: string
}

function Duration({ maxDuration, labelledBy }: DurationProps) {
  const { form } = SESSIONS
  const { field, minutes, typed } = useMinutes(maxDuration)
  const [other, setOther] = useState(
    () =>
      minutes !== '' &&
      !DURATION_CHIPS.some((chip) => chip.minutes === minutes),
  )
  const live = useHydrated()
  const title = useId()
  return (
    <div
      id="duracao"
      role="group"
      aria-labelledby={labelledBy ?? title}
      className="flex scroll-mt-2xl flex-col gap-sm"
    >
      {labelledBy === undefined && (
        <h2 id={title} className={CHOICE_TITLE}>
          {form.time}
        </h2>
      )}
      {live && (
        <TimeChips
          pressed={other ? null : minutes}
          other={timeOf(Number(minutes))}
          onChip={(chip) => {
            // A second tap on the chip pressed takes the time out (#1579).
            const again = !other && minutes === chip
            if (field.current)
              fill(field.current, again ? '' : (timeOf(Number(chip)) ?? ''))
            setOther(false)
          }}
          onOther={() => {
            if (other) {
              if (field.current) fill(field.current, '')
              setOther(false)
              return
            }
            // Shown before the tap ends: the field takes the typing.
            flushSync(() => setOther(true))
            field.current?.focus()
          }}
        />
      )}
      <OtherDuration
        live={live}
        shown={!live || other}
        maxDuration={maxDuration}
        minutes={minutes}
        fieldRef={field}

        onTyped={typed}
      />
    </div>
  )
}

/** The Duração mínima (#540), in the Tempo step under the maximum
 * (#1505). */
function MinDuration({
  minDuration,
}: {
  minDuration: Parameters<typeof inputValue>[0]
}) {
  const { form } = SESSIONS
  return (
    <div className={grid}>
      <ActionTextField
        name="duracao-min"
        type="number"
        min={1}
        label={form.minDuration}
        hint={form.durationHint}
        defaultValue={inputValue(minDuration)}
      />
    </div>
  )
}

const MIN_RATING_OPTIONS = [
  { value: '', label: SESSIONS.form.minRatingNone },
  ...MIN_RATINGS.map((rating) => ({
    value: String(rating),
    label: SESSIONS.form.minRatingChoice(rating),
  })),
]

/** The vote counts offered; one asked that is not among them (by the
 * chat) is offered too, so editing keeps it. */
const MIN_VOTES = [10_000, 50_000, 100_000, 500_000]

const minVotesOptions = (asked: number | undefined) => [
  { value: '', label: SESSIONS.form.minVotesNone },
  ...[...new Set([...MIN_VOTES, ...(asked === undefined ? [] : [asked])])]
    .toSorted((a, b) => a - b)
    .map((votes) => ({
      value: String(votes),
      label: SESSIONS.form.minVotesChoice(votes),
    })),
]

/** The Nota mínima and the votes on the IMDb, side by side (#648). */
function Popularity({ asked }: { asked: Asked }) {
  const { form } = SESSIONS
  return (
    <div className={grid}>
      <SelectField
        name="nota-minima"
        label={form.minRating}
        options={MIN_RATING_OPTIONS}
        defaultValue={inputValue(asked.minRating) ?? ''}
      />
      <SelectField
        name="votos-minimos"
        label={form.minVotes}
        options={minVotesOptions(asked.minVotes)}
        defaultValue={inputValue(asked.minVotes) ?? ''}
      />
    </div>
  )
}

/** How many films, the Grupo step's first (#1531), with the language an
 * old request rode along with. */
function ListCount({ asked }: { asked: Asked }) {
  const { form } = SESSIONS
  return (
    <div
      ref={controlValues({ idioma: asked.language })}
      id={ADJUST_IDS.constraints}
      className={grid}
    >
      <ActionTextField
        name="quantos"
        type="number"
        min={1}
        max={50}
        label={form.count}
        hint={form.countHint}
        defaultValue={inputValue(asked.count)}
      />
    </div>
  )
}

/** "Só das nossas listas" (#504), in the Limites step (#1531): the films
 * come from the Presentes' lists, wherever they stream. */
function ListsOnly({ asked }: { asked: Asked }) {
  return (
    <div className={requestFieldsPills}>
      <Option name="so-das-listas" defaultChecked={asked.watchlistOnly}>
        {SESSIONS.form.watchlistOnly}
      </Option>
    </div>
  )
}

/** The triggers (#1505: in the Limites step, out of Ajustar). */
function Triggers({ asked }: { asked: Asked }) {
  const { form } = SESSIONS
  return (
    <ActionTextField
      name="gatilhos"
      label={form.triggers}
      hint={form.triggersHint}
      defaultValue={asked.triggers?.join(', ')}
    />
  )
}

/** The years of "Ano exato" (#1506): any range the chips do not say. */
function YearFields({
  asked,
  since,
  until,
  onInput,
}: {
  asked: Asked
  since?: RefObject<HTMLInputElement | null>
  until?: RefObject<HTMLInputElement | null>
  onInput?: () => void
}) {
  const year = { type: 'number', min: 1870, max: 2100 } as const
  return (
    <div className={grid}>
      <ActionTextField
        name="desde"
        {...year}
        label={SESSIONS.form.since}
        hint={SESSIONS.form.yearHint}
        defaultValue={inputValue(asked.since)}
        inputRef={since}
        onInput={onInput}
      />
      <ActionTextField
        name="ate"
        {...year}
        label={SESSIONS.form.until}
        hint={SESSIONS.form.yearHint}
        defaultValue={inputValue(asked.until)}
        inputRef={until}
        onInput={onInput}
      />
    </div>
  )
}

/** The list filters "Ano exato" works beside: their state, and the way
 * to take a group out (`useRequestFilters`). */
type DecadeFilters = {
  state: FilterState
  clear: (groups: readonly string[]) => void
}

/** "Ano exato" of Gênero e época (#1506, #1531): any range the Década's
 * chips do not say, folded under them. The Década itself is the list
 * filters' group, the Galeria's three-state chips (#1556): a decade in
 * or out. A year typed takes the decades out; a decade chosen clears the
 * years. Before the script, the years in a fieldset of their own. */
function ExactYears({
  asked,
  filters,
}: {
  asked: Asked
  filters: DecadeFilters
}) {
  const live = useHydrated()
  const since = useRef<HTMLInputElement>(null)
  const until = useRef<HTMLInputElement>(null)
  const decades = JSON.stringify(filters.state.decades ?? {})
  const before = useRef(decades)
  useEffect(() => {
    if (before.current === decades) return
    before.current = decades
    if (decades === '{}') return
    for (const field of [since.current, until.current])
      if (field && field.value !== '') fill(field, '')
  }, [decades])
  const read = () => {
    const typed = Boolean(since.current?.value || until.current?.value)
    if (typed) filters.clear(['decades'])
  }
  const years = (
    <YearFields asked={asked} since={since} until={until} onInput={read} />
  )
  if (!live)
    return (
      <fieldset className="flex flex-col gap-sm">
        <legend className={CHOICE_TITLE}>{REQUEST_STEPS.exactYear}</legend>
        {years}
      </fieldset>
    )
  return (
    <FoldRow
      summary={REQUEST_STEPS.exactYear}
      open={asked.since !== undefined || asked.until !== undefined}
    >
      {years}
    </FoldRow>
  )
}

/** The Painel's réguas of Pedir filme's Painel step (#1531): every one
 * but Novo ↔ Clássico, which the Década of Gênero e época says now. A
 * request that has it off its default (Editar o pedido, a Casa's Padrões)
 * keeps it, as it came. */
const PANEL_LEFT_OUT = 'era'

function PanelSliders({
  sliders,
  steps,
  onStep,
}: {
  sliders: readonly PanelSlider[]
  steps: Readonly<Record<string, number>>
  onStep: (slider: string, step: number) => void
}) {
  const era = sliders.find((slider) => slider.name === PANEL_LEFT_OUT)
  const kept = era ? steps[era.name] : undefined
  return (
    <div
      className="contents"
      ref={
        era && kept !== undefined && kept !== era.defaultStep
          ? controlValues({
              [panelField(era.name)]: kept,
              [panelDefaultField(era.name)]: era.defaultStep,
            })
          : undefined
      }
    >
      {sliders
        .filter((slider) => slider.name !== PANEL_LEFT_OUT)
        .map((slider) => (
          <SliderRow
            key={slider.name}
            slider={slider}
            step={steps[slider.name] ?? slider.defaultStep}
            onStep={onStep}
          />
        ))}
    </div>
  )
}

/** "O que conta no serviço", the Galeria's offer types (#1177), in Onde
 * assistir under the services (#1531): assinatura and grátis count when
 * none is chosen. */
function OfferTypes({ asked }: { asked: Asked }) {
  const { gallery } = REQUEST_STEPS
  const chosen = new Set(
    (asked.filters?.offerTypes ?? []).map(
      (type) =>
        (Object.keys(SESSION_OFFERS) as SessionOffer[]).find(
          (offer) => SESSION_OFFERS[offer] === type,
        ) ?? '',
    ),
  )
  return (
    <fieldset className="flex flex-col gap-sm">
      <legend className={CHOICE_TITLE}>{gallery.offers}</legend>
      <p className="text-caption text-fg-2">{gallery.offersHint}</p>
      <div className={requestFieldsPills}>
        {(Object.keys(SESSION_OFFERS) as SessionOffer[]).map((offer) => (
          <Option
            key={offer}
            name="oferta"
            value={offer}
            defaultChecked={chosen.has(offer)}
          >
            {gallery.offerNames[offer]}
          </Option>
        ))}
      </div>
    </fieldset>
  )
}

/** "Os 250 de maior nota", the Galeria's filter (#658), in Origem e
 * prêmios (#1531): a chip of the house, a box under it. */
function TopRated({ on }: { on: boolean }) {
  return (
    <div className={requestFieldsPills}>
      <Option name="maior-nota" defaultChecked={on}>
        {REQUEST_STEPS.gallery.topRated}
      </Option>
    </div>
  )
}

const AGE_RATING_OPTIONS = [
  { value: '', label: REQUEST_STEPS.gallery.ageRatingAny },
  ...SESSION_AGE_RATINGS.map((badge) => ({
    value: badge,
    label: REQUEST_STEPS.gallery.ageRatingOf(badge),
  })),
]

/** The top 250 and the "Classificação indicativa", the Galeria's
 * "Classificação até" (#1102), in Origem e prêmios (#1531). */
function OriginExtras({ asked }: { asked: Asked }) {
  const { gallery } = REQUEST_STEPS
  return (
    <div className="flex flex-col gap-lg">
      <TopRated on={asked.filters?.topRated === true} />
      <Select
        name="classificacao"
        label={gallery.ageRating}
        hint={gallery.ageRatingHint}
        options={AGE_RATING_OPTIONS}
        defaultValue={asked.filters?.maxAgeRating ?? ''}
      />
    </div>
  )
}

const FORM = 'form[action="/sessoes/nova/enviar"]'

const formInPage = () => document.querySelector<HTMLFormElement>(FORM)

/** What the page opened with, that decides what the saved draft does. */
type Opened = {
  owner: string | undefined
  /** Clear the saved draft (`?limpar=sim`). */
  clearDraft: boolean
  /** A Casa or Repetir shortcut replaces the saved draft. */
  replaceDraft: boolean
  /** The form the page came filled with (a note, a shortcut). */
  filled: boolean
  similar?: string
  withPeople?: string
}

/** The Pedir filme draft saved in this browser (#1690): the one the page
 * restores, with the films and people a shortcut added. A draft that does
 * not parse is no draft. */
function useSavedRequestDraft(opened: Opened) {
  const { owner, clearDraft, replaceDraft, filled, similar, withPeople } =
    opened
  const revision = useSyncExternalStore(
    subscribeRequestDraft,
    requestDraftRevision,
    () => -1,
  )
  const text = useMemo(() => requestDraftAt(owner, revision), [owner, revision])
  const saved = useMemo(
    () =>
      clearDraft || replaceDraft || filled ? null : parseRequestDraft(text),
    [clearDraft, filled, replaceDraft, text],
  )
  const merged = useMemo(
    () =>
      saved ? mergeRequestDraft(saved, { similar, people: withPeople }) : null,
    [saved, similar, withPeople],
  )
  const restored = useMemo(() => {
    if (!merged) return null
    const data = new FormData()
    for (const control of merged.controls)
      if (control.checked !== false) data.append(control.name, control.value)
    return { fields: draftOf(data), reading: null }
  }, [merged])
  return { saved, merged, restored }
}

/** Puts the saved draft into the form once it is in the page, or clears,
 * replaces or starts it as the page opened; `restoring` is up while the
 * fields are set back, and `initialized` once the form may save. */
function useRequestDraftRestore(
  opened: Opened & {
    ready: boolean
    saved: ReturnType<typeof useSavedRequestDraft>['saved']
    merged: ReturnType<typeof useSavedRequestDraft>['merged']
    step: StepScreenId | undefined
    screen: StepScreenId
  },
) {
  const {
    owner,
    clearDraft,
    replaceDraft,
    filled,
    similar,
    withPeople,
    ready,
    saved,
    merged,
    step,
    screen,
  } = opened
  const hydrated = useHydrated()
  const restoring = useRef(false)
  const initialized = useRef(false)
  const started = useRef(false)
  const applied = useRef(false)
  useEffect(() => {
    if (started.current || !hydrated || !owner || !ready) return
    started.current = true
    const form = formInPage()
    if (!form) return
    if (clearDraft) {
      clearRequestDraft(owner)
      window.history.replaceState(null, '', '/sessoes/nova')
    } else if (replaceDraft) {
      clearRequestDraft(owner)
      saveRequestDraft(owner, { controls: controlsOf(form), step: screen })
    } else if (filled) {
      // A note (`?nota=`) is the form she just posted, shown as it came
      // back; the saved draft changes only when she edits it (#1690), so
      // an old note in the history does not wipe a newer one.
    } else if (saved) {
      return
    } else if (similar || withPeople) {
      saveRequestDraft(owner, { controls: controlsOf(form), step: screen })
    }
    initialized.current = true
  }, [
    clearDraft,
    filled,
    hydrated,
    owner,
    ready,
    replaceDraft,
    saved,
    screen,
    similar,
    withPeople,
  ])
  useEffect(() => {
    if (!merged || !owner || applied.current) return
    const form = formInPage()
    if (!form) return
    applied.current = true
    restoring.current = true
    restoreControls(form, merged.controls)
    restoring.current = false
    saveRequestDraft(owner, { ...merged, step: step ?? merged.step })
    initialized.current = true
  }, [merged, owner, step])
  return { restoring, initialized }
}

// "Por causa de" (#1116): the child Restrição a child among the Presentes turns on, which the Dono may turn off for
// the night.

const PRESENT_CHILD_COPY = {
  /** The box: "Criança de 9 anos", or with a baby, only free films. */
  label: (age: number) =>
    age === 0 ? 'Com criança: só filmes livres' : `Criança de ${age} anos`,
  because: (name: string) =>
    `por causa de ${name}. Desmarque para hoje não ter limite de idade.`,
  /** Why the age is one less than this year's birthday gives (#1212). */
  born: (year: number, age: number) =>
    `Nasceu em ${year}: conta ${age} anos até o fim do ano.`,
  /** The Restrições' select while the box shows (#1212). */
  select: {
    label: 'Criança',
    other: 'Outra idade',
    otherHint: (name: string) => `no lugar da de ${name}`,
    boxAge: 'a da caixa de cima',
  },
} as const

// "Por causa de" (#1116): when a Presente marked on the form is a child (her age is on her Pessoa), the child
// Restrição comes checked for the youngest one, with her name; unchecked, the night has no age limit (`child:
// false`). It follows the form's `presentes` boxes as the Dono marks them; before the JavaScript, the ones the page
// came with.

/** The Presentes the form around `anchor` has marked, as the Dono marks
 * them; `selected` before the JavaScript. */
function useMarkedPresentes(
  anchor: RefObject<HTMLElement | null>,
  selected: readonly string[],
) {
  const [present, setPresent] = useState(selected)
  useEffect(() => {
    const form = anchor.current?.closest('form')
    if (!form) return
    const read = () => {
      const now = new FormData(form).getAll('presentes').map(String)
      setPresent((before) => (before.join() === now.join() ? before : now))
    }
    read()
    form.addEventListener('change', read)
    return () => form.removeEventListener('change', read)
  }, [anchor])
  return present
}

function PresentChild({
  people,
  selected,
  off = false,
}: {
  people: readonly ChildPerson[]
  /** The Presentes the form starts with. */
  selected: readonly string[]
  /** The night had it off (`child: false`): the box starts unchecked. */
  off?: boolean
}) {
  const anchor = useRef<HTMLDivElement>(null)
  const present = useMarkedPresentes(anchor, selected)
  const youngest = youngestPresent(people, present)
  return (
    <div ref={anchor} className="flex flex-col gap-xs empty:hidden">
      {youngest && (
        <>
          <div ref={controlValues({ [PRESENT_CHILD_SHOWN]: 'sim' })}>
            <Option
              key={youngest.age}
              name={PRESENT_CHILD}
              value={String(youngest.age)}
              defaultChecked={!off}
            >
              {PRESENT_CHILD_COPY.label(youngest.age)}
            </Option>
          </div>
          <p className="text-caption text-fg-2">
            {PRESENT_CHILD_COPY.because(youngest.name)}
          </p>
          {youngest.birthYear !== undefined && youngest.age !== 0 && (
            <p className="text-caption text-fg-2">
              {PRESENT_CHILD_COPY.born(youngest.birthYear, youngest.age)}
            </p>
          )}
        </>
      )}
    </div>
  )
}

/** The Restrições' "Criança" (#1212): with the "por causa de" box on the
 * form it is not a second child control but another age in place of the
 * box's, which still wins over it (#1116), and its empty choice is the
 * box's. */
function ChildSelect({
  people,
  selected,
  options,
  defaultValue,
}: {
  people: readonly ChildPerson[]
  selected: readonly string[]
  options: readonly { value: string; label: string }[]
  defaultValue: string
}) {
  const anchor = useRef<HTMLDivElement>(null)
  const youngest = youngestPresent(people, useMarkedPresentes(anchor, selected))
  const copy = PRESENT_CHILD_COPY.select
  return (
    <div ref={anchor} className="contents">
      <SelectField
        name="crianca"
        label={youngest === null ? copy.label : copy.other}
        {...(youngest !== null && { hint: copy.otherHint(youngest.name) })}
        options={
          youngest === null
            ? options
            : options.map((o) =>
                o.value === '' ? { value: '', label: copy.boxAge } : o,
              )
        }
        defaultValue={defaultValue}
      />
    </div>
  )
}

// --- "Em uma frase" ------------------------------------------------------------
//
// The Dono's sentence, kept with the Session, and "Ler" (#199), which posts the form with `ler=sim` to come back with
// it filled from the sentence on top of what she had set. Under it, once read, what the sentence filled, what it left
// out and what it could not decide: a title of several films lists them, each with "Usar", as the Catálogo search.

/** What the reading of `reading` says, one line each; `pick` is the link
 * that takes a film for "Parecido com". */
const labels = (candidates: readonly { label: string }[]) =>
  candidates.map((candidate) => candidate.label)

type Ambiguity = PageReading['ambiguities'][number]

/** The reading's doubts by how they show: a title of several films lists
 * them, with "Usar"; a title the Catálogo does not have, the search with
 * the words in it; the rest is a line. */
function sortAmbiguities(ambiguities: readonly Ambiguity[]) {
  const films: Ambiguity[] = []
  const missing: Ambiguity[] = []
  const others: Ambiguity[] = []
  for (const a of ambiguities) {
    if (a.field !== 'similar') others.push(a)
    else if (a.candidates.length > 0) films.push(a)
    else missing.push(a)
  }
  return { films, missing, others }
}

/** What the Leitura understood, what it did not, and what it read two
 * ways. */
function readingLines(
  reading: PageReading,
  others: readonly Ambiguity[],
  owner: string | undefined,
) {
  const said = SESSIONS.form.reading
  return [
    reading.understood.length > 0
      ? said.understood(reading.understood.map((label) => spoken(label, owner)))
      : said.nothing,
    reading.notUnderstood.length > 0 &&
      said.notUnderstood(reading.notUnderstood),
    others.length > 0 &&
      said.ambiguous(
        others.map((a) => ({
          words: a.words,
          candidates: labels(a.candidates),
        })),
      ),
  ].filter((line) => line !== false)
}

/** A Parecido the Leitura read as more than one film: one to pick. */
function SimilarChoices({
  ambiguity,
  pick,
  onPick,
}: {
  ambiguity: Ambiguity
  pick: (id: string) => string
  onPick?: (film: ChosenFilm & { label: string }) => void
}) {
  return (
    <div className="flex flex-col gap-xs">
      <p className="text-caption">
        {SESSIONS.form.reading.similarAmbiguous(ambiguity.words)}
      </p>
      <ul className="flex flex-col">
        {ambiguity.candidates.map((film) => (
          <Item
            key={film.id}
            actions={
              <PickFilm
                id={film.id}
                label={film.label}
                pick={pick}
                onPick={onPick}
              />
            }
          >
            <span className="font-semibold">{film.label}</span>
          </Item>
        ))}
      </ul>
    </div>
  )
}

function ReadingSaid({
  reading,
  pick,
  onPick,
  owner,
}: {
  reading: PageReading
  pick: (id: string) => string
  onPick?: (film: ChosenFilm & { label: string }) => void
  /** The logged-in Dono's name: she is "você" in the sentence. */
  owner?: string
}) {
  const said = SESSIONS.form.reading
  const { films, missing, others } = sortAmbiguities(reading.ambiguities)
  const lines = readingLines(reading, others, owner)
  return (
    <>
      {/* A plain line under the field, not a box like it (#1353). */}
      <p role="status" className="-mt-sm text-meta text-fg-2">
        {lines.map((line) => (
          <span key={line} className="block">
            {line}
          </span>
        ))}
      </p>
      {missing.map((a) => (
        <p key={a.words} className="text-caption">
          {said.missing(a.words)}{' '}
          <AppLink
            href={`/sessoes/nova?${new URLSearchParams({ buscar: a.words }).toString()}`}
            className="font-semibold text-fg"
          >
            {said.missingSearch}
          </AppLink>
        </p>
      ))}
      {films.map((a) => (
        <SimilarChoices
          key={a.words}
          ambiguity={a}
          pick={pick}
          onPick={onPick}
        />
      ))}
    </>
  )
}

function Sentence({
  text,
  reading,
  pick,
  onPick,
  busy,
  owner,
}: {
  text?: string
  reading: PageReading | null
  pick: (id: string) => string
  onPick?: (film: ChosenFilm & { label: string }) => void
  busy: string | null
  owner?: string
}) {
  const { form } = SESSIONS
  return (
    <div
      ref={controlValues({ [READ_SENTENCE]: reading ? text : undefined })}
      className="flex flex-col gap-lg"
    >
      <div className="flex flex-col gap-sm sm:flex-row sm:items-end">
        <div className="min-w-0 flex-1">
          <ActionTextField
            name="pedido"
            label={form.words}
            hint={form.wordsHint}
            placeholder={form.wordsPlaceholder}
            defaultValue={text}
          />
        </div>
        <Submit
          name="ler"
          value="sim"
          disabled={busy !== null}
          className="self-start sm:self-auto"
        >
          <BusyLabel
            busy={busy === 'ler'}
            label={form.read}
            pending={form.reading.busy}
          />
        </Submit>
      </div>
      {reading && (
        <ReadingSaid
          reading={reading}
          pick={pick}
          onPick={onPick}
          owner={owner}
        />
      )}
    </div>
  )
}

// --- the Nova Sessão form ------------------------------------------------------

const pills = 'flex flex-wrap gap-sm'

/** The form's fields as "Ler" left them; none before a reading. */
type NewSessionAsked = Partial<SessionRequestForm>

/** The form's value of the Regra asked for. */
const ruleChoice = (rule: NewSessionAsked['rule']) =>
  (Object.keys(RULE_CHOICES) as (keyof typeof RULE_CHOICES)[]).find(
    (choice) => RULE_CHOICES[choice] === (rule ?? 'default'),
  )

/** The night the form asks for so far: who ("Só você", "Para vocês
 * dois"), then the request. It is the one summary of the request (#1166). */
function nightOf(
  data: FormData,
  options: RequestOptions,
  extras: NightExtras,
): { who: string | null; request: string[] } {
  const people = presentOf(data)
  const one = options.people.find((p) => p.person === people[0])
  const who =
    people.length === 0
      ? null
      : people.length === 1
        ? one?.owner
          ? SESSIONS.form.alone
          : one
            ? SESSIONS.form.forOne(one.name)
            : null
        : SESSIONS.form.together(people.length)
  // The filters named as the sheet names them (#1239), not "+ 2 filtros".
  const label = options.lists
    ? knownLabelIn(
        listGroups(options.lists, listStateOf(fieldsOf(data), SESSION_PARAMS)),
      )
    : undefined
  return {
    who,
    request: requestOf(data, label ? { ...extras, label } : extras),
  }
}

/** Nova Sessão with the search of `query` and the draft of `note`: "Usar"
 * adds a film to the ones "Parecido com" already has (`similar`). */
const similarHref =
  (
    similar: string | undefined,
    query: string | undefined,
    note: string | undefined,
    kind: 'show' | undefined,
  ) =>
  (id: string) => {
    const params = new URLSearchParams({
      parecido: similarParam(`${similar ?? ''},${id}`) ?? id,
    })
    if (query !== undefined) params.set('buscar', query)
    if (note !== undefined) params.set('nota', note)
    if (kind === 'show') params.set('tipo', 'serie')
    return `/sessoes/nova?${params.toString()}`
  }

/** `/sessoes/nova`: the form that opens a Session (`recommendSession`). A
 * plain POST to `/sessoes/nova/enviar`: it works before the JavaScript.
 * `options` is null when the engine cannot run on this server. Above it,
 * folded until it is needed, the Catálogo search (`search`) fills
 * "Parecido com" (`similar`). `draft` is the form "Ler" filled, kept in the
 * note `note`: the form comes back with it. */
const NO_STALE = { sessions: [], today: null }

type NewSessionProps = {
  options: RequestOptions | null
  refusal?: SessionRequestRefusal
  search?: SearchAnswer | null
  similar?: string
  /** The people of "Com" to start with (`?com=`, the name page's "Nova
   * Sessão com", #650): QIDs by comma. */
  withPeople?: string
  /** Séries de TV to start with (`?tipo=serie`, a show page's "Nova
   * Sessão parecida com esta", #930). */
  kind?: 'show'
  draft?: NewSessionDraft | null
  note?: string
  /** The Presentes to start with: "Pedir filme de novo com essa turma"
   * (#272). */
  attendees?: readonly string[]
  /** "Salvar como Programa" went through (#635): `?programa=salvo`. */
  programSaved?: boolean
  /** "Mais alguém?" came back (#971): `?pessoa=`, or `?pessoa-erro=`. */
  added?: PersonAdded
  /** Her open Sessões from before today: asked about first (#546). */
  stale?: { sessions: readonly StaleSession[]; today: string | null }
  /** The screen of the step flow the address names (`?passo=`, #1480). */
  step?: StepScreenId
  /** Clear the saved Pedir filme draft (`?limpar=sim`). */
  clearDraft?: boolean
  /** Whether a Casa or Repetir shortcut replaces the saved draft. */
  replaceDraft?: boolean
}

/** The screen the page opens on with no `?passo=` (#1480): a Pessoa just
 * made is on Quem, a search on Parecido, a refusal on its step, and a
 * form filled ("Refazer com", a Casa's page, a film or a name to start
 * from) on the summary; else the first step. A sentence read, a Programa
 * and a Casa's chip come back with the step they were tapped on (#1504). */
function startOf(
  props: NewSessionProps,
  saved: { step: string } | null,
): StepScreenId {
  if (!props.step && saved && isStepScreen(saved.step)) return saved.step
  if (props.added?.person || props.added?.refusal) return 'quem'
  if (props.search) return 'parecido'
  if (props.refusal) return refusalStep(props.refusal)
  const filled =
    props.draft || props.similar || props.withPeople || props.programSaved
  return filled ? 'resumo' : 'quem'
}

/** The page's draft and steps: the Casa tapped, the draft saved in this
 * browser (#1690) or the one the page came with, and the step flow. */
function useNewSessionPage(props: NewSessionProps) {
  const { options, search, similar, withPeople, kind, note } = props
  const draft = props.draft ?? null
  const casa = useHouseholdTap(options, draft, `${note ?? ''} ${similar ?? ''}`)
  const owner = options?.people.find((person) => person.owner)?.person
  const opened = {
    owner,
    clearDraft: props.clearDraft === true,
    replaceDraft: props.replaceDraft === true,
    filled: draft !== null,
    similar,
    withPeople,
  }
  const { saved, merged, restored } = useSavedRequestDraft(opened)
  const shown = restored ?? casa.draft
  // The films of the draft, then the ones "Usar" took since.
  const films = similarParam(
    [...(shown?.fields.similar ?? []), similar ?? ''].join(','),
  )
  const flow = useStepFlow(props.step ?? null, startOf(props, saved))
  const { restoring, initialized } = useRequestDraftRestore({
    ...opened,
    ready: options !== null,
    saved,
    merged,
    step: props.step,
    screen: flow.screen,
  })
  return {
    casa,
    owner,
    shown,
    films,
    pick: similarHref(films, search?.query, note, kind),
    flow,
    restoring,
    initialized,
    formKey: `${note ?? ''} ${films ?? ''} ${casa.taps} ${saved ? 'restored' : 'fresh'}`,
  }
}

export function NewSession(props: NewSessionProps) {
  const {
    options,
    refusal,
    search = null,
    withPeople,
    kind,
    note,
    attendees,
    programSaved,
    added,
    stale = NO_STALE,
  } = props
  const { form } = SESSIONS
  const {
    casa,
    owner,
    shown,
    films,
    pick,
    flow,
    restoring,
    initialized,
    formKey,
  } = useNewSessionPage(props)
  const first = flow.screen === STEPS[0]
  return (
    <SessionFrame
      back={SESSIONS.today}
      backTo="/"
      backAction={
        options !== null && !first ? <StepBack flow={flow} /> : undefined
      }
    >
      {options === null && (
        <h1 className="text-display font-stretch-condensed">{form.title}</h1>
      )}
      {first && <StaleLine sessions={stale.sessions} today={stale.today} />}
      {options === null ? (
        <Alert>{SESSIONS.unavailable}</Alert>
      ) : (
        <NewSessionForm
          key={formKey}
          options={options}
          similar={films}
          withPeople={withPeople}
          kind={kind}
          draft={shown}
          onHousehold={casa.tap}
          pick={pick}
          search={search}
          note={note}
          refusal={refusal}
          attendees={attendees}
          programSaved={programSaved}
          added={added}
          flow={flow}
          owner={owner}
          restoring={restoring}
          initialized={initialized}
        />
      )}
    </SessionFrame>
  )
}

/** The form's fields to start with: the draft's, or the Presentes asked
 * for. */
const startingFields = (
  draft: NewSessionDraft | null,
  attendees: readonly string[] | undefined,
  kind: 'show' | undefined,
): NewSessionAsked =>
  draft?.fields ?? {
    ...(attendees && { attendees: [...attendees] }),
    ...(kind && { kind }),
  }

/** The night the form asks for so far, kept as the Dono changes it: on
 * the bar by Recomendar (#272). */
function useNight(asked: NewSessionAsked) {
  const [data, setData] = useState<FormData | null>(null)
  const [attendees, setAttendees] = useState<readonly string[]>([])
  const [kind, setKind] = useState<'film' | 'show'>(
    asked.kind === 'show' ? 'show' : 'film',
  )
  // The fields as the form holds them, for the Programa that still holds
  // (#1103); a field refused mid-typing keeps the last ones.
  const [fields, setFields] = useState<NewSessionAsked>(asked)
  const read = useCallback((data: FormData) => {
    setData(data)
    const now = readSessionContext(data)
    if (now !== null) setFields(now)
    setKind(data.get('tipo') === 'serie' ? 'show' : 'film')
    const people = presentOf(data)
    setAttendees((now) => (now.join() === people.join() ? now : people))
  }, [])
  const listen = (event: FormEvent<HTMLFormElement>) =>
    read(new FormData(event.currentTarget))
  // What the form starts with, once it is in the page.
  const start = useCallback(
    (form: HTMLFormElement | null) => {
      if (form) read(new FormData(form))
    },
    [read],
  )
  return { data, attendees, kind, fields, listen, start, read }
}

type NewSessionFormProps = {
  options: RequestOptions
  similar?: string
  withPeople?: string
  kind?: 'show'
  draft: NewSessionDraft | null
  pick: (id: string) => string
  search: SearchAnswer | null
  note?: string
  refusal?: SessionRequestRefusal
  attendees?: readonly string[]
  /** "Salvar como Programa" went through (#635). */
  programSaved?: boolean
  added?: PersonAdded
  /** The step flow (#1480): the screen shown and the way between. */
  flow: StepFlow
  /** A Casa's chip tapped (#1578): the form filled in the browser. */
  onHousehold?: (form: HTMLFormElement, slug: string) => void
  owner?: string
  restoring: { current: boolean }
  initialized: { current: boolean }
}

/** A Casa's chip, tapped with the script (#1578): the form is filled at
 * once from the Casa the page already has (its members and Padrões, by
 * the server's rule), with no post, no redirect and no page read again;
 * the form remounts on the new draft, and what follows the Presentes (the
 * Grade de sementes) loads behind it. Without the script the chip still
 * posts `usar-casa`. The draft filled holds until the page comes with
 * another (`base`: a post's note, a film taken). */
function useHouseholdTap(
  options: RequestOptions | null,
  draft: NewSessionDraft | null,
  base: string,
) {
  const [filled, setFilled] = useState<{
    base: string
    draft: NewSessionDraft
    slug: string
    taps: number
  } | null>(null)
  const current = filled?.base === base ? filled : null
  const shown = current?.draft ?? draft
  // The pill tapped keeps the focus across the remount, or the first
  // pill after "Sem Casa", which goes away.
  useEffect(() => {
    if (current === null) return
    const pills = [
      ...document.querySelectorAll<HTMLButtonElement>(
        'button[name="usar-casa"]',
      ),
    ]
    ;(pills.find((pill) => pill.value === current.slug) ?? pills[0])?.focus()
  }, [current])
  const tap = (form: HTMLFormElement, slug: string) => {
    const now = draftOf(new FormData(form))
    const household = options?.households?.find((h) => h.household === slug)
    const fields =
      slug === ''
        ? { ...now, household: undefined }
        : household
          ? fillFromHousehold(now, household)
          : now
    setFilled({
      base,
      slug,
      taps: (current?.taps ?? 0) + 1,
      draft: {
        fields,
        reading: shown?.reading ?? null,
        ...(household && {
          filled: { by: 'household' as const, name: household.name },
        }),
      },
    })
  }
  return { draft: shown, tap, taps: current?.taps ?? 0 }
}

/** The post in place: a refusal comes back on the form, in an alert. */
function useRequestPost(
  refusal: SessionRequestRefusal | undefined,
  opened?: (to: string) => void,
) {
  const { refused, alert, onAnswer } = useRefusalInPlace(
    refusal,
    refusalOn(isSessionRequestRefusal, '/sessoes/nova'),
  )
  // A Session opened: its Cartaz opens with the same-phone swipe (#1482).
  const onOpened = (to: string) => {
    const refused = onAnswer(to)
    if (!refused) {
      askPhoneSwipe(to)
      const url = new URL(to, window.location.origin)
      if (
        /^\/sessoes\/[^/]+$/u.test(url.pathname) &&
        url.searchParams.get('feito') === 'aberta'
      )
        opened?.(to)
    }
    return refused
  }
  return { refused, alert, ...useMutationSubmit(onOpened) }
}

/** Who watches: the Casa, its chips and "Chamar mais alguém". The
 * child's age is the Limites step's (#1480). */
function Who({
  options,
  asked,
  added,
  busy,
  filled,
}: {
  options: RequestOptions
  asked: ReturnType<typeof startingFields>
  added: PersonAdded
  busy: string | null
  /** What filled the steps: a Casa's says so under the Casas (#1556). */
  filled?: FormFilled
}) {
  const households = options.households ?? []
  return (
    <AttendeeOptions
      people={options.people}
      selected={asked.attendees}
      chips={households.find((h) => h.household === asked.household)?.members}
      household={
        <>
          <HouseholdChips
            households={households}
            chosen={asked.household}
            sliders={options.sliders}
            busy={busy !== null}
          />
          {filled?.by === 'household' && <FilledBy filled={filled} />}
        </>
      }
      add={added}
      busy={busy === 'acrescentar-pessoa'}
      bare
    />
  )
}

/** The Grade de sementes opens on Já vi: films anyone in Quem has seen
 * (#1582). */
const SEED_START = { seen: 'seen' } as const

/** The form's state: the fields it starts with, the post in place, the
 * films of the Parecido, the night as the Dono changes it, the Sessão de
 * hoje it may continue, the Grade de sementes and the Painel. */
function useRequestForm(props: NewSessionFormProps) {
  const { options, similar, kind: startKind, draft, refusal, attendees } = props
  const asked = startingFields(draft, attendees, startKind)
  const live = useHydrated()
  const { alert, ...post } = useRequestPost(refusal, () => {
    if (props.owner) clearRequestDraft(props.owner)
  })
  const films = useChosenFilms(similar)
  const { start, ...heard } = useNight(asked)
  const today = overlapping(
    options.today,
    live ? heard.attendees : (asked.attendees ?? []),
  )
  const choice = useTodayChoice(today, post.onSubmit, post.send)
  const grid = useSeedGrid({
    attendees: heard.attendees,
    chosen: films.chosen,
    take: films.take,
    drop: films.drop,
    loaders: seedLoaders,
    kind: heard.kind,
    // Pedir filme opens on the films the group has seen (#1582).
    startFilters: SEED_START,
  })
  const panel = usePanel(options.sliders, asked.panel, asked.moods, () =>
    startingTags(asked, options.popularTags),
  )
  const childUp = childAsked(options.presets, asked)
  // The one child control (#1276): the chips while a child Programa
  // holds or the request already says an age (Ler, a Casa); else the
  // "por causa de" box.
  const childChips = childUp !== null || typeof asked.child === 'number'
  const similarLabels = films.chosen.map((film) => film.label ?? film.id)
  const filters = useRequestFilters({
    lists: options.lists,
    initial: sessionListState({
      ...asked,
      withPeople: peopleOf(asked, props.withPeople),
    }),
    moods: heard.data?.getAll('climas').map(String) ?? asked.moods ?? [],
    onChange: heard.read,
  })
  const state = {
    asked,
    live,
    post,
    films,
    heard,
    today,
    choice,
    grid,
    panel,
    filters,
  }
  // The refs apart: the alert's and the form's.
  return {
    state: { ...state, childUp, childChips, similarLabels },
    alert,
    start,
  }
}

type RequestForm = ReturnType<typeof useRequestForm>['state']

/** The words of each step for the summary, as the form holds it now. */
function linesOf(
  data: FormData | null,
  options: RequestOptions,
  state: RequestForm,
  learned: Learned,
) {
  const { asked } = state
  const household = options.households?.find(
    (h) => h.household === asked.household && h.services.length > 0,
  )
  return data
    ? stepLines(data, {
        people: options.people,
        services: (options.services ?? []).map((s) => ({
          id: s.id,
          name: s.name ?? null,
        })),
        householdServices: household?.services.map(
          (s) => s.name ?? String(s.id),
        ),
        similar: state.similarLabels,
        panel: movedSteps(
          withListSize(options.sliders, listSizeOf(data)),
          state.panel.steps,
        ),
        tags: tagsSummary(state.panel.chips.chips),
        label: options.lists
          ? knownLabelIn(
              listGroups(
                options.lists,
                listStateOf(fieldsOf(data), SESSION_PARAMS),
                learned,
              ),
            )
          : undefined,
      })
    : null
}

/** Keeps the Pedir filme draft (#1690). Reading the whole form is the slow
 * part, so it is not read on every keystroke: an edit marks the draft, read
 * when the step changes, the form goes away (the page left in the app) or
 * the page is hidden or left in the browser. A step change with no edit
 * only moves the step of the saved draft. */
function useDraftSaver(props: NewSessionFormProps) {
  const { owner, initialized, restoring, flow } = props
  const form = useRef<HTMLFormElement | null>(null)
  // The clears count when she last edited, or null with no edit to save.
  const pending = useRef<number | null>(null)
  const save = useEffectEvent((step?: StepScreenId) => {
    const edited = pending.current
    pending.current = null
    if (!owner) return
    const at = step ?? flow.screen
    if (edited === null) {
      const stored = parseRequestDraft(storedRequestDraft(owner))
      if (stored) {
        if (stored.step !== at) saveRequestDraft(owner, { ...stored, step: at })
        return
      }
    } else if (edited !== requestDraftClears()) return
    if (form.current)
      saveRequestDraft(owner, { controls: controlsOf(form.current), step: at })
  })
  const flush = useEffectEvent(() => {
    if (pending.current !== null) save()
  })
  const step = flow.screen
  useEffect(() => {
    if (!owner || !initialized.current || restoring.current) return
    if (!form.current)
      form.current = document.querySelector<HTMLFormElement>(
        'form[action="/sessoes/nova/enviar"]',
      )
    save(step)
  }, [step, initialized, owner, restoring])
  useEffect(() => {
    const onLeave = () => flush()
    const onHidden = () => {
      if (document.visibilityState === 'hidden') flush()
    }
    window.addEventListener('pagehide', onLeave)
    document.addEventListener('visibilitychange', onHidden)
    return () => {
      window.removeEventListener('pagehide', onLeave)
      document.removeEventListener('visibilitychange', onHidden)
      flush()
    }
  }, [])
  return {
    edited: (event: FormEvent<HTMLFormElement>) => {
      if (!owner || !initialized.current || restoring.current) return
      form.current = event.currentTarget
      pending.current = requestDraftClears()
    },
  }
}

function NewSessionForm(props: NewSessionFormProps) {
  const { options, note, flow } = props
  const { state, alert, start } = useRequestForm(props)
  const { post, heard, today, choice, live } = state
  const saver = useDraftSaver(props)
  useRefusedStep(post.refused, flow)
  usePrepareOnSummary(flow.screen)
  const night =
    heard.data &&
    nightOf(heard.data, options, {
      steps: movedSteps(
        withListSize(options.sliders, listSizeOf(heard.data)),
        state.panel.steps,
      ),
      tags: tagsSummary(state.panel.chips.chips),
      similar: state.similarLabels,
    })
  return (
    <MutationForm
      submit={sessionRequestSubmit}
      values={{ passo: flow.screen, nota: note }}
      ref={start}

      action="/sessoes/nova/enviar"
      aria-label={SESSIONS.form.label}
      onSubmit={(event) => {
        const { submitter } = event.nativeEvent as SubmitEvent
        if (
          props.onHousehold &&
          submitter instanceof HTMLButtonElement &&
          submitter.name === 'usar-casa'
        ) {
          event.preventDefault()
          props.onHousehold(event.currentTarget, submitter.value)
          return
        }
        choice.onSubmit(event)
      }}
      onChange={heard.listen}
      onInput={saver.edited}
      onKeyDown={stepEnter(flow)}
      className={STEP_FORM}
    >
      <EnterSends />
      {/* The step she posts from, to come back to (#1504). */}

      {post.refused && (
        <div ref={alert}>
          <Alert>{SESSIONS.refusals[post.refused]}</Alert>
        </div>
      )}
      <PostFailed failed={post.failed} />
      {state.filters.fields}
      <FirstSteps form={props} state={state} />
      <MiddleSteps form={props} state={state} />
      <ListSteps form={props} state={state} />
      <LastSteps form={props} state={state} />
      <StepScreen
        id="resumo"
        flow={flow}
        title={REQUEST_STEPS.summary.title}
        lead={REQUEST_STEPS.summary.lead}
      >
        <SummaryBody form={props} state={state} />
      </StepScreen>
      <StepCount screen={flow.screen} data={heard.data} />
      <RecommendBar
        night={night}
        busy={post.busy}
        today={today}
        choice={live ? choice : null}
        nav={
          flow.screen === 'resumo' ? undefined : (
            <StepNav flow={flow} now={<RecommendNow busy={post.busy} />} />
          )
        }
      />
    </MutationForm>
  )
}

/** A refusal the post came back with in place takes her to the step of
 * its field, where the alert is above it (#1480). */
function useRefusedStep(
  refused: SessionRequestRefusal | undefined,
  flow: StepFlow,
) {
  const go = useEffectEvent((to: StepScreenId) => flow.go(to))
  useEffect(() => {
    if (refused) go(refusalStep(refused))
  }, [refused])
}

/** Recomendar já (#1480): the form's submit on a step, as the summary's
 * Recomendar; the steps left keep their defaults. */
function RecommendNow({ busy }: { busy: string | null }) {
  const disabled = busy !== null
  return (
    <button
      type="submit"
      disabled={disabled}
      className={buttonVariants({ variant: 'option' })}
    >
      <BusyLabel
        busy={disabled && busy !== 'ler' && busy !== 'continuar'}
        label={REQUEST_STEPS.now}
        pending={SESSIONS.form.submitting}
      />
    </button>
  )
}

type StepsProps = { form: NewSessionFormProps; state: RequestForm }

/** Quem, with the ways to fill the rest at once (the sentence, the
 * Programas; the Casas are at the top of Quem), and Filme ou série. */
function RequestShortcuts({
  form,
  state,
  ownerName,
}: StepsProps & { ownerName: string | undefined }) {
  const { options } = form
  const { asked, post, live, films } = state
  const { shortcuts } = REQUEST_STEPS
  return (
    <section
      aria-labelledby="atalhos"
      className="flex flex-col gap-lg border-t border-line pt-xl"
    >
      <div className="flex flex-col gap-2xs">
        <h2 id="atalhos" className={CHOICE_TITLE}>
          {shortcuts.title}
        </h2>
        <p className="text-meta text-fg-2">{shortcuts.lead}</p>
      </div>
      <Sentence
        text={asked.request}
        reading={form.draft?.reading ?? null}
        pick={form.pick}
        onPick={live ? films.take : undefined}
        busy={post.busy}
        owner={ownerName}
      />
      {options.presets.length > 0 && (
        <div className="flex flex-col gap-sm">
          <div className="flex flex-wrap gap-x-sm gap-y-md">
            <PresetChips
              presets={options.presets}
              fields={state.heard.fields}
              busy={post.busy}
            />
          </div>
          {form.draft?.filled?.by === 'preset' && (
            <FilledBy filled={form.draft.filled} />
          )}
        </div>
      )}
    </section>
  )
}

function FirstSteps({ form, state }: StepsProps) {
  const { options, flow } = form
  const { asked, post } = state
  const owner = options.people.find((p) => p.owner)
  const { steps } = REQUEST_STEPS
  return (
    <>
      <StepScreen
        id="quem"
        flow={flow}
        title={steps.quem.title}
        lead={steps.quem.lead}
      >
        <Who
          options={options}
          asked={asked}
          added={form.added ?? {}}
          busy={post.busy}
          filled={form.draft?.filled}
        />
        <RequestShortcuts form={form} state={state} ownerName={owner?.name} />
      </StepScreen>
      <StepScreen
        id="tipo"
        flow={flow}
        title={steps.tipo.title}
        lead={steps.tipo.lead}
      >
        <Kind kind={asked.kind === 'show' ? 'show' : 'film'} fixed={false} />
      </StepScreen>
    </>
  )
}

/** What filled the steps, on the step she stays on (#1504): a Casa's
 * chip or a Programa's, under the chip she tapped (#1556). */
function FilledBy({ filled }: { filled: FormFilled }) {
  return (
    <p role="status" className="text-body-m text-pretty text-fg-2">
      {REQUEST_STEPS.filled[filled.by](filled.name)}
    </p>
  )
}

/** Clima, Parecido, Quanto tempo, Onde assistir and the Limites. */
function MiddleSteps({ form, state }: StepsProps) {
  const { options, flow } = form
  const { asked, filters } = state
  const { steps } = REQUEST_STEPS
  return (
    <>
      <StepScreen
        id="clima"
        flow={flow}
        title={steps.clima.title}
        lead={REQUEST_STEPS.clima.lead(filters.state.moods)}
      >
        <MoodStep
          moods={chipMoods(options.sliders, options.moods)}
          chosen={asked.moods}
          filters={filters.state}
          onFilters={filters.apply}
        />
      </StepScreen>
      <SimilarStep form={form} state={state} />
      <TimeAndServices
        flow={flow}
        asked={asked}
        filters={filters}
        choice={oursOf(options, asked)}
      />
      <StepScreen
        id="limites"
        flow={flow}
        title={steps.limites.title}
        lead={steps.limites.lead}
      >
        <Limits options={options} state={state} />
      </StepScreen>
    </>
  )
}

/** Gênero e época, Origem e prêmios and Tags: the Galeria's filters
 * (#1531), with its pieces. */
function ListSteps({ form, state }: StepsProps) {
  const { options, flow } = form
  const { asked, filters, panel, live } = state
  const { steps } = REQUEST_STEPS
  return (
    <>
      <StepScreen
        id="genero"
        flow={flow}
        title={steps.genero.title}
        lead={steps.genero.lead}
      >
        <GenreAndEra asked={asked} filters={filters} />
      </StepScreen>
      <StepScreen
        id="origem"
        flow={flow}
        title={steps.origem.title}
        lead={steps.origem.lead}
      >
        <FilterGroups filters={filters} ids={ORIGIN_GROUPS} />
        <OriginExtras asked={asked} />
      </StepScreen>
      <StepScreen
        id="tags"
        flow={flow}
        title={steps.tags.title}
        lead={steps.tags.lead}
      >
        <TagPicker
          popular={options.popularTags}
          chips={panel.chips}
          search={searchTagsFor}
          live={live}
          hint={TAG_PICKER.stepHint}
        />
        <FilterGroups filters={filters} ids={['tags']} />
      </StepScreen>
    </>
  )
}

/** Gênero e época: the genres and the Década, the Galeria's three-state
 * chips (#1556: a decade in or out, as in Explorar's Mais filtros), then
 * "Ano exato". */
function GenreAndEra({
  asked,
  filters,
}: {
  asked: NewSessionAsked
  filters: RequestFilters
}) {
  return (
    <>
      <FilterGroups filters={filters} ids={['genres', 'decades']} />
      <ExactYears asked={asked} filters={filters} />
    </>
  )
}

/** The Painel without Novo ↔ Clássico, and the Grupo: how many films, the
 * Regra and the Série na ordem (#1531). */
function LastSteps({ form, state }: StepsProps) {
  const { options, flow } = form
  const { asked, panel, heard } = state
  const { steps } = REQUEST_STEPS
  return (
    <>
      <StepScreen
        id="painel"
        flow={flow}
        title={steps.painel.title}
        lead={steps.painel.lead}
      >
        <PanelSliders
          sliders={withListSize(
            options.sliders,
            listSizeOf(heard.data ?? null),
          )}
          steps={panel.steps}
          onStep={panel.setStep}
        />
      </StepScreen>
      <StepScreen
        id="grupo"
        flow={flow}
        title={steps.grupo.title}
        lead={steps.grupo.lead}
      >
        <ListCount asked={asked} />
        <Rule options={options} asked={asked} />
        <SeriesOrder asked={asked} />
      </StepScreen>
    </>
  )
}

/** The Limites step's first row: "Só filmes que ninguém viu" (on by
 * default; unchecked, the request carries `unseen: false`, #996, #1505), then nada triste, lento
 * or violento; Editar o pedido's too (#1481). */
function NightNo({ asked }: { asked: NewSessionAsked }) {
  return (
    <div className={pills} ref={controlValues({ [UNSEEN_SHOWN]: 'sim' })}>
      <Option name="sem-ja-visto" defaultChecked={asked.unseen !== false}>
        {SESSIONS.form.unseen}
      </Option>
      <Option name="sem-tristeza" defaultChecked={asked.noSad}>
        {SESSIONS.form.noSad}
      </Option>
      <Option name="sem-lento" defaultChecked={asked.noSlow}>
        {SESSIONS.form.noSlow}
      </Option>
      <Option name="sem-violencia" defaultChecked={asked.noViolence}>
        {SESSIONS.form.noViolence}
      </Option>
    </div>
  )
}

/** The Limites step: what takes films out for the night's reasons (#1531):
 * só não vistos, nada triste, lento or violento, the child's age, the Nota
 * mínima and the votes, the triggers and Só das nossas listas. */
function Limits({
  options,
  state,
}: {
  options: RequestOptions
  state: RequestForm
}) {
  const { asked, childUp, childChips } = state
  const { fields } = state.heard
  return (
    <>
      <NightNo asked={asked} />
      {childChips ? (
        <ChildAge
          age={typeof fields.child === 'number' ? fields.child : 0}
          youngest={youngestPresent(options.people, asked.attendees ?? [])}
          optional={childUp === null}
        />
      ) : (
        <PresentChild
          people={options.people}
          selected={asked.attendees ?? []}
          off={asked.child === false}
        />
      )}
      <Popularity asked={asked} />
      <Triggers asked={asked} />
      <ListsOnly asked={asked} />
    </>
  )
}

/** The Parecido step: "Parecido com um filme?" with the Grade de
 * sementes, and "Com um diretor ou ator?", a list filters' group. */
function SimilarStep({ form, state }: StepsProps) {
  const { flow } = form
  const { live, films } = state
  const { steps } = REQUEST_STEPS
  return (
    <StepScreen
      id="parecido"
      flow={flow}
      title={steps.parecido.title}
      lead={steps.parecido.lead}
    >
      <Similar
        search={form.search}
        similar={form.similar}
        pick={form.pick}
        films={live ? films : null}
        seeds={
          live && (
            <SeedGrid
              {...state.grid}
              chosen={films.chosen}
              lists={form.options.lists ?? null}
            />
          )
        }
      />
      <FilterGroups filters={state.filters} ids={['people']} />
    </StepScreen>
  )
}

/** The summary's body: a line per step and "Salvar como Programa". */
function SummaryBody({ form, state }: StepsProps) {
  const { options, flow } = form
  const { post } = state
  // A person the link brought (`?com=`) is named as the sheet names her,
  // once her name comes back from the search.
  const { learned } = useLearned(
    state.heard.data
      ? listStateOf(fieldsOf(state.heard.data), SESSION_PARAMS)
      : {},
  )
  const lines = linesOf(state.heard.data, options, state, learned)
  // Above the pinned bar, after the steps she set (#1593).
  const save = (
    <SaveProgram
      refusal={post.refused}
      saved={form.programSaved}
      busy={post.busy !== null}
    />
  )
  return (
    <>
      {lines ? (
        <StepSummary lines={lines} onGo={flow.go}>
          {save}
          <AppLink
            href="/sessoes/nova?limpar=sim"
            className="self-start text-link underline"
          >
            Limpar
          </AppLink>
        </StepSummary>
      ) : (
        save
      )}
    </>
  )
}

/** Enter in any field sends the form, as before "Ler" came above: the
 * first submit button is the one Enter presses. With a search not run yet
 * in its field, the server searches instead (`searchAsked`). */
function EnterSends() {
  return (
    <>
      <button type="submit" name="tecla" value="enter" hidden>
        {SESSIONS.form.submit}
      </button>
    </>
  )
}

/** What Só o que temos offers (#500): the services of the Casa the form
 * was filled from, when it has some, or the picker. */
const oursOf = (
  options: RequestOptions,
  asked: NewSessionAsked,
): OnlyOursChoice => {
  const household = options.households?.find(
    (h) => h.household === asked.household && h.services.length > 0,
  )
  return {
    household: household
      ? { name: household.name, services: household.services }
      : null,
    offered: options.services ?? null,
  }
}

/** Whether `submitter` opens a Session: Recomendar, or Enter with no
 * search waiting in its field nor a name in "Mais alguém?" (#971); "Ler",
 * a Programa or "Continuar nela" do not. */
function opens(form: HTMLFormElement, submitter: HTMLElement | null) {
  const name = submitter?.getAttribute('name') ?? ''
  if (name === '') return true
  if (name !== 'tecla') return false
  const data = new FormData(form)
  const typed = (field: string) => {
    const value = data.get(field)
    return typeof value === 'string' && value.trim() !== ''
  }
  return !typed('buscar') && !typed('pessoa-nova')
}

/** Today's open Session (#548), offered only when the Presentes checked
 * share someone besides the Dono looking with it (#1117): another group is
 * another night, and plain Recomendar opens it. */
const overlapping = (
  today: TodaySession | null,
  checked: readonly string[],
): TodaySession | null => {
  const marked = new Set(checked)
  return today?.attendees.some((p) => !p.owner && marked.has(p.person))
    ? today
    : null
}

/** With an open Session of today (#548), the choice between it and
 * another comes when the Dono sends the form (#933), not before: the
 * first Recomendar asks, "Continuar nela" goes to its edit with this form,
 * and "Abrir outra" sends this form as it is. */
function useTodayChoice(
  today: TodaySession | null,
  onSubmit: (event: FormEvent<HTMLFormElement>) => void,
  send: (form: HTMLFormElement, submitter: HTMLElement | null) => void,
) {
  const [asking, setAsking] = useState<HTMLFormElement | null>(null)
  return {
    asking: asking !== null,
    onSubmit: (event: FormEvent<HTMLFormElement>) => {
      const { submitter } = event.nativeEvent as SubmitEvent
      if (today !== null && opens(event.currentTarget, submitter)) {
        event.preventDefault()
        setAsking(event.currentTarget)
        return
      }
      onSubmit(event)
    },
    another: () => {
      if (asking === null) return
      setAsking(null)
      send(asking, null)
    },
    /** Back to the form, asking nothing: a tap on the dimmed room. */
    dismiss: () => setAsking(null),
  }
}

/** The form of Pedir filme and Editar o pedido: it fills `SessionFrame`'s
 * column, so its bar's `mt-auto` reaches the window's foot (#1532). */
const STEP_FORM = 'flex flex-1 flex-col gap-3xl'

/** A form's bar at the window's foot (`data-action-bar`): Nova Sessão's
 * Recomendar and Editar o pedido's Salvar (#1166). `sticky` pins it on a
 * long step; `mt-auto`, in a `STEP_FORM`, on a short one (#1532). */
const ACTION_BAR =
  'sticky bottom-0 z-10 mt-auto -mx-4 flex flex-col gap-2 border-t border-line bg-raised px-4 pt-3 pb-sheet-foot'

/** The bar's line: the room the button leaves, on two lines at most. */
const ACTION_BAR_LINE =
  'line-clamp-2 min-w-0 flex-1 basis-32 text-caption text-fg-2'

type RecommendBarProps = {
  night: ReturnType<typeof nightOf> | null
  busy: string | null
  today: TodaySession | null
  /** The choice at submit time, once the JavaScript runs. */
  choice: {
    asking: boolean
    another: () => void
    dismiss: () => void
  } | null
  /** On a step of Pedir filme (#1480): Recomendar já and Continuar, in
   * place of the night and Recomendar, unless today's Session asks. */
  nav?: ReactNode
}

/** The bar's buttons. The choice exists to bring her back to tonight's
 * Session (#548, #933): while it asks, "Continuar nela" is the one velvet,
 * in the corner, and "Abrir outra" the outline (#1353). Before the
 * JavaScript (`choice` null), Recomendar is the form's velvet and opens
 * one, with "Continuar nela" beside it. `today` is set while it asks. */
function BarButtons({
  today,
  choice,
  busy,
}: Pick<RecommendBarProps, 'today' | 'choice' | 'busy'>) {
  const { form } = SESSIONS
  const disabled = busy !== null
  return (
    <div className="ml-auto flex shrink-0 flex-wrap justify-end gap-sm">
      {today && choice && (
        <button
          type="button"
          onClick={choice.another}
          disabled={disabled}
          className={buttonVariants({ variant: 'option' })}
        >
          {form.another}
        </button>
      )}
      {today && (
        <button
          type="submit"
          name="continuar"
          value={today.id}
          disabled={disabled}
          className={buttonVariants({
            variant: choice ? 'primary' : 'option',
          })}
        >
          {form.continueToday}
        </button>
      )}
      {today && choice ? null : (
        <button
          type="submit"
          disabled={disabled}
          className={buttonVariants({ variant: 'primary' })}
        >
          <BusyLabel
            busy={disabled && busy !== 'ler' && busy !== 'continuar'}
            label={form.submit}
            pending={form.submitting}
          />
        </button>
      )}
    </div>
  )
}

/** Recomendar stays a thumb away, above the tabs, with the night so far
 * (#272). With an open Session of today (`today`, #548), the choice to
 * continue in it ("Continuar nela", to its edit filled with this form) or
 * open another comes once the Dono presses Recomendar (`choice`, #933);
 * before the JavaScript, "Continuar nela" sits beside Recomendar. */
function RecommendBar({ night, busy, today, choice, nav }: RecommendBarProps) {
  const { form } = SESSIONS
  const asking = today !== null && (choice === null || choice.asking)
  if (nav && !asking)
    return (
      <div data-action-bar="" className={ACTION_BAR}>
        {nav}
      </div>
    )
  return (
    <>
      {/* While Recomendar asks, the room dims behind the bar, as behind a
          sheet: the question is the one thing to answer, and a tap on the
          dimmed page goes back to the form (#1238). */}
      {choice?.asking && (
        <div
          aria-hidden="true"
          onClick={choice.dismiss}
          className="fixed inset-0 z-10 bg-scrim"
        />
      )}
      <div data-action-bar="" className={ACTION_BAR}>
        {asking && (
          <p role={choice ? 'alert' : undefined} className="text-fg">
            {form.today(
              today.attendees.filter((p) => !p.owner).map((p) => p.name),
              clockTime(today.openedAt),
            )}
            {choice && ` ${form.todayAsk}`}
          </p>
        )}
        {/* Recomendar keeps its corner whatever the night says (#1158): the
          line takes the room left, on two lines at most, and only a pair
          of buttons too wide for the phone goes under it, still at the
          end. */}
        <div className="flex flex-wrap items-center gap-md">
          {/* While it asks, the question says who: the line's "Para vocês
            dois" would be a stray caption beside the two buttons (#1353). */}
          <p className={ACTION_BAR_LINE}>
            {night &&
              [
                ...(night.who === null || choice?.asking ? [] : [night.who]),
                ...night.request,
              ].join(' · ')}
          </p>
          <BarButtons
            today={asking ? today : null}
            choice={choice}
            busy={busy}
          />
        </div>
      </div>
    </>
  )
}

/** The films "Parecido com" took, from the ids the page came with. */
function useChosenFilms(similar: string | undefined) {
  const [chosen, setChosen] = useState<readonly ChosenFilm[]>(() =>
    (similar ?? '')
      .split(',')
      .filter((id) => id !== '')
      .map((id) => ({ id })),
  )
  const take = (film: ChosenFilm) =>
    setChosen((films) =>
      films.some((f) => f.id === film.id) ? films : [...films, film],
    )
  const drop = (id: string) =>
    setChosen((films) => films.filter((f) => f.id !== id))
  const name = useCallback(
    (id: string, label: string) =>
      setChosen((films) => films.map((f) => (f.id === id ? { id, label } : f))),
    [],
  )
  return { chosen, take, drop, name }
}

/** "Parecido com um filme?", the Parecido step's (#1157, #1480): the Catálogo
 * search, then the Grade de sementes, which shows the films taken
 * (#1646). `films` is null before the JavaScript: a field of ids, and "Usar" a link (`pick`). */
function Similar({
  search,
  similar,
  pick,
  films,
  seeds,
}: {
  search: SearchAnswer | null
  similar?: string
  pick: (id: string) => string
  films: ReturnType<typeof useChosenFilms> | null
  seeds: ReactNode
}) {
  const { form } = SESSIONS
  return (
    <AdjustSection id={ADJUST_IDS.similar} title={form.searchFold}>
      <SessionFilmLookup
        name="buscar"
        label={form.searchLabel}
        answer={search}
        pick={pick}
        onPick={films?.take}
        keep
      />
      {films ? (
        <ChosenFilms
          name="parecido"
          label={form.similar}
          empty={form.similarNone}
          films={films.chosen}
          onRemove={films.drop}
          onLabel={films.name}
          // The grid's "Sua escolha" shows the picks, the search's too:
          // a pick shows once (#1646).
          shown={false}
        />
      ) : (
        <ActionTextField
          name="parecido"
          label={form.similar}
          hint={form.similarHint}
          defaultValue={similar}
        />
      )}
      {seeds}
    </AdjustSection>
  )
}

/** The people "Com" starts with: the draft's, or the page's `?com=`. */
const peopleOf = (asked: NewSessionAsked, withPeople: string | undefined) =>
  asked.withPeople ?? withPeople?.split(',') ?? []

function Rule({
  options,
  asked,
}: {
  options: RequestOptions
  asked: NewSessionAsked
}) {
  const { form } = SESSIONS
  const chosen = ruleChoice(asked.rule)
  return (
    <AdjustSection title={form.rule}>
      <div className="flex flex-col gap-sm" role="radiogroup">
        {Object.keys(RULE_CHOICES).map((value) => (
          <Option
            key={value}
            type="radio"
            shape="row"
            name="regra"
            value={value}
            defaultChecked={value === chosen}
          >
            {form.rules[value as keyof typeof RULE_CHOICES]}
          </Option>
        ))}
      </div>
      <SelectField
        name="de"
        label={form.by}
        hint={form.byHint}
        options={[
          { value: '', label: form.byNone },
          ...options.people.map((p) => ({ value: p.person, label: p.name })),
        ]}
        defaultValue={asked.by ?? ''}
      />
    </AdjustSection>
  )
}

/** The Série na ordem (#165): three modes, the default checked and
 * marked. */
function SeriesOrder({ asked }: { asked: NewSessionAsked }) {
  const { form } = SESSIONS
  return (
    <AdjustSection title={form.seriesOrder} lead={form.seriesOrderLead}>
      <div className="flex flex-col gap-sm" role="radiogroup">
        {(
          Object.keys(
            SERIES_ORDER_CHOICES,
          ) as (keyof typeof SERIES_ORDER_CHOICES)[]
        ).map((value) => (
          <Option
            key={value}
            type="radio"
            shape="row"
            name="serie"
            value={value}
            defaultChecked={
              asked.seriesOrder
                ? asked.seriesOrder === SERIES_ORDER_CHOICES[value]
                : value === DEFAULT_SERIES_ORDER_CHOICE
            }
          >
            {form.seriesOrders[value]}
            {value === DEFAULT_SERIES_ORDER_CHOICE && (
              <span className="text-caption">
                <OptionHint>
                  {' · '}
                  {form.seriesOrderDefault}
                </OptionHint>
              </span>
            )}
          </Option>
        ))}
      </div>
    </AdjustSection>
  )
}

type PresetChipsProps = {
  presets: readonly SessionPreset[]
  fields: NewSessionAsked
  busy: string | null
}

/** The Programas (#402), a group of the card before the Climas'
 * (#1157): each posts the form with `programa=`, and it comes back with
 * the Programa's Climas and Restrições marked on top of what the Dono had
 * set; the Dono's own come last (#635). A Programa whose fields the form
 * still asks stays marked (#1103). Under each chip, what it marks, read
 * before the tap, on a phone too (#1166), whole (#1556: the one cut line of
 * #1460 said "c…" on a phone); on a phone each Programa is a row. The chip
 * is the pill of a Clima or of the time, marked the same way. */
function PresetChips({ presets, fields, busy }: PresetChipsProps) {
  const id = useId()
  return presets.map((preset, index) => {
    const marked = presetHolds(preset.fields, fields)
    return (
      <div
        key={preset.name}
        className="flex w-full min-w-0 flex-col items-start gap-2xs min-[560px]:w-auto min-[560px]:max-w-72"
      >
        <button
          type="submit"
          name="programa"
          value={preset.name}
          disabled={busy !== null}
          aria-pressed={marked}
          aria-describedby={`${id}-${index}`}
          className={CHOICE_PILL}
        >
          {marked && <InlineIcon name="check" className="size-4 shrink-0" />}
          <MarkText>{preset.name}</MarkText>
          {preset.own && (
            <span className="text-caption font-normal">{PROGRAMS.own}</span>
          )}
        </button>
        <p
          id={`${id}-${index}`}
          className="w-full px-sm text-caption text-pretty text-fg-2"
        >
          {presetSummary(preset.fields)}
        </p>
      </div>
    )
  })
}

/** The child Programa the form starts with, its fields as it set them;
 * null with none (#1103). */
const childAsked = (
  presets: readonly SessionPreset[],
  asked: NewSessionAsked,
) =>
  presets.find(
    (preset) =>
      preset.fields.child !== undefined && presetHolds(preset.fields, asked),
  ) ?? null

type ChildAgeProps = {
  age: number
  youngest: YoungestChild | null
  /** No Programa holds the age: a chip takes it off. */
  optional: boolean
}

/** "Idade da criança mais nova" as chips, under a child Programa (#1103):
 * L, 10 and 12, and the age the form had if it is another, in order. It
 * is the one child control while the Programa is up or the request says
 * an age (#1276): it starts on the youngest child marked, and says so;
 * with no Programa, "sem criança" takes the age off. */
function ChildAge({ age, youngest, optional }: ChildAgeProps) {
  const { form } = SESSIONS
  const ages = form.youngestAges.some((a) => a.value === age)
    ? form.youngestAges
    : [...form.youngestAges, { value: age, label: String(age) }].toSorted(
        (a, b) => a.value - b.value,
      )
  return (
    <fieldset className="flex flex-col gap-sm">
      <legend className="font-display text-control text-ink">
        {form.youngestAge}
      </legend>
      <p className="text-caption text-fg-2">
        {youngest !== null && youngest.age === age
          ? form.youngestAgeOf(youngest.name, age)
          : form.youngestAgeLead}
      </p>
      <div
        ref={
          optional ? controlValues({ [PRESENT_CHILD_SHOWN]: 'sim' }) : undefined
        }
        className={pills}
        role="radiogroup"
        aria-label={form.youngestAge}
      >
        {optional && (
          <>
            {/* Unchecked, the age is off tonight, as the box's (#1116). */}

            <Option type="radio" name="crianca" value="">
              {form.childNone}
            </Option>
          </>
        )}
        {ages.map(({ value, label }) => (
          <Option
            key={value}
            type="radio"
            name="crianca"
            value={String(value)}
            defaultChecked={value === age}
          >
            {label}
          </Option>
        ))}
      </div>
    </fieldset>
  )
}

function TimeAndServices({
  flow,
  asked,
  filters,
  choice,
  sendHousehold,
}: {
  flow: StepFlow
  asked: NewSessionAsked
  filters: RequestFilters
  choice: OnlyOursChoice
  sendHousehold?: boolean
}) {
  const { steps } = REQUEST_STEPS
  return (
    <>
      <StepScreen
        id="tempo"
        flow={flow}
        title={steps.tempo.title}
        lead={steps.tempo.lead}
      >
        <Duration
          maxDuration={asked.maxDuration}
          labelledBy="passo-tempo-titulo"
        />
        <MinDuration minDuration={asked.minDuration} />
      </StepScreen>
      <StepScreen id="onde" flow={flow} title={steps.onde.title}>
        <OnlyOurs
          choice={choice}
          sendHousehold={sendHousehold}
          asked={asked.onlyOurs}
          open={oursOpen(filters, asked)}
          listed={filters.services}
          onAny={() => filters.clear(['services'])}
        >
          <FilterGroups filters={filters} ids={['services']} />
          <OfferTypes asked={asked} />
        </OnlyOurs>
      </StepScreen>
    </>
  )
}

/** One group, as a compact row (#1099): a checkbox with the group's name,
 * its labels and its three tapes side by side; the titles are for the
 * screen reader, which hears the tapes as the group. The whole card is the
 * checkbox's label, so a tap anywhere on it marks the group; marked, it
 * takes the one chosen look (`ds/chosen.ts`): the velvet outline, 2px, on
 * the light velvet (#1423). Its weight stays, so the card never reflows. */
function GroupCard({
  group,
  checked,
  full,
  onToggle,
}: {
  group: PickGroup
  checked: boolean
  /** The most groups are marked: the others wait. */
  full: boolean
  onToggle: (checked: boolean) => void
}) {
  return (
    <label className="flex min-w-0 cursor-pointer flex-col gap-xs rounded-md border border-line bg-raised p-sm has-checked:border-2 has-checked:border-brand has-checked:bg-brand-tint has-disabled:cursor-default has-disabled:opacity-60">
      <span className="flex items-start gap-xs">
        <input
          type="checkbox"
          name="grupo"
          value={group.id}
          disabled={full && !checked}
          onChange={(e) => onToggle(e.target.checked)}
          className="mt-[2px] size-5 shrink-0 accent-brand"
        />
        <span className="text-control-s font-bold text-balance text-fg">
          {group.name}
        </span>
      </span>
      <span className="line-clamp-2 text-caption text-fg-2">
        {group.labels.join(' · ')}
      </span>
      <span className="grid grid-cols-3 gap-2xs" aria-hidden="true">
        {group.films.map((film) => (
          <SessionCover
            key={film.id}
            poster={film.poster}
            title={film.title}
            sizes="(min-width: 560px) 80px, 15vw"
            className="w-full"
          />
        ))}
      </span>
      <span className="sr-only">
        {group.films.map((film) => film.title).join(', ')}
      </span>
    </label>
  )
}

/** The bar held at the foot of the screen (#1099): how many are marked,
 * "Pronto" with them and "Nenhum", so she never scrolls to the end of the
 * groups to send. With the JavaScript, Pronto waits for a group: at
 * "0 de 3" the one thing to do is Nenhum (#1357). Before it, the form
 * posts as it is and the server answers an empty Pronto. */
function GroupPickBar({
  busy,
  picked,
  max,
  waits,
}: {
  busy: boolean
  picked: number
  max: number
  /** Nothing marked yet: Pronto is off. */
  waits: boolean
}) {
  return (
    <div className="sticky bottom-0 z-10 -mx-4 flex items-center gap-sm border-t border-line bg-raised px-4 pt-sm pb-bar-safe">
      <p
        aria-live="polite"
        className="me-auto text-caption font-bold text-fg tabular-nums"
      >
        {GROUP_PICK.picked(picked, max)}
        <span className="sr-only">{GROUP_PICK.pickedSr}</span>
      </p>
      <button
        type="submit"
        name="acao"
        value="nenhum"
        disabled={busy}
        className={buttonVariants({ variant: 'option' })}
      >
        {GROUP_PICK.none}
      </button>
      <button
        type="submit"
        name="acao"
        value="escolher"
        disabled={busy || waits}
        className={buttonVariants()}
      >
        {GROUP_PICK.send}
      </button>
    </div>
  )
}

/** The groups as cards to mark, the ids in `picked`; `full` once `max`
 * are marked. */
function GroupCards({
  choices,
  boxes,
  picked,
  full,
  onToggle,
}: {
  choices: NonNullable<PairwisePage['groups']>['choices']
  boxes: RefObject<HTMLFieldSetElement | null>
  picked: ReadonlySet<string>
  full: boolean
  onToggle: (id: string, on: boolean) => void
}) {
  return (
    <fieldset ref={boxes} className="flex flex-col gap-md">
      <legend className="sr-only">{GROUP_PICK.legend}</legend>
      <div className="grid max-w-[880px] grid-cols-2 gap-sm min-[560px]:gap-md">
        {choices.map((group) => (
          <GroupCard
            key={group.id}
            group={group}
            checked={picked.has(group.id)}
            full={full}
            onToggle={(on) => onToggle(group.id, on)}
          />
        ))}
      </div>
    </fieldset>
  )
}

type GroupPickQuestionProps = {
  groups: NonNullable<PairwisePage['groups']>
  link: PairwiseLink
  failed?: boolean
  back: string
  owner?: string | null
  /** She is a Dona: no one else decides on her answer (#1214). */
  dona?: boolean
}

/** `/participar/perguntas` before the pairs (#415): "Qual destes grupos tem
 * mais a sua cara?", the groups as cards to mark, 1 to `max` of them, as a
 * plain form to `/participar/perguntas/grupos` (with the JavaScript, by
 * `fetch`, and once `max` are marked the others wait). The bar at the
 * foot of the screen sends: "Pronto" the marked groups, "Nenhum" none.
 * Then the pairs, which say the groups were kept. */
export function GroupPickQuestion({
  groups,
  link,
  failed = false,
  back,
  owner = null,
  dona = false,
}: GroupPickQuestionProps) {
  // A group marked before the page hydrates counts too (#984).
  const boxes = useRef<HTMLFieldSetElement>(null)
  const { marked: picked, mark } = useMarkedAtHydration(boxes, () => [])
  const { max, choices } = groups
  const live = useHydrated()
  return (
    <section aria-labelledby="pergunta" className="flex flex-col gap-lg">
      <h1
        id="pergunta"
        className="text-display font-stretch-condensed text-balance"
      >
        {GROUP_PICK.title}
      </h1>
      <p className="max-w-[60ch] text-pretty text-fg-2">
        {GROUP_PICK.lead(owner, max, dona)}
      </p>
      {failed && <GroupPickAlert>{GROUP_PICK.failed(max)}</GroupPickAlert>}
      <ValidatedForm
        submit={groupPickSubmit}
        values={{
          sessao: link.session,
          chave: link.token,
          presente: link.person,
        }}
        action="/participar/perguntas/grupos"
        label={GROUP_PICK.title}
        className="flex flex-col gap-md"
      >
        {(busy) => (
          <>
            <GroupCards
              choices={choices}
              boxes={boxes}
              picked={picked}
              full={picked.size >= max}
              onToggle={mark}
            />
            <GroupPickBar
              busy={busy}
              picked={picked.size}
              max={max}
              waits={live && picked.size === 0}
            />
          </>
        )}
      </ValidatedForm>
      <AppLink href={back} className={buttonVariants({ variant: 'link' })}>
        {GROUP_PICK.back}
      </AppLink>
    </section>
  )
}

// The Sessão's "Já vi?" and "Classificação" (#1294), the Galeria's block in Ajustar's Filtros: "Só filmes que ninguém
// viu" as a choice of two (`sem-ja-visto`, with the field that says the form showed it, #996), and the child's
// rating, or, in Nova Sessão, where the Programa's chips and the "por causa de" box hold the age (#1276), the line
// that says so, only with a child marked (#1424).

const CHILD_OPTIONS = [
  { value: '', label: SESSIONS.form.childNone },
  { value: '0', label: SESSIONS.form.childNoAge },
  ...Array.from({ length: MAX_CHILD_AGE }, (_, i) => ({
    value: String(i + 1),
    label: SESSIONS.form.childAge(i + 1),
  })),
]

const UNSEEN_OPTIONS = [
  { value: 'sim', label: SESSIONS.form.unseenOnly },
  { value: '', label: SESSIONS.form.unseenToo },
] as const

type SessionSeenAndRatingProps = {
  asked: Partial<SessionRequestForm>
  /** The child's rating is here (Editar o pedido), with the Pessoas the
   * form offers and the Presentes it starts with, for the "por causa de"
   * box (#1212); none, it is Nova Sessão's other controls'. */
  child?: {
    readonly people: readonly ChildPerson[]
    readonly attendees: readonly string[]
  }
  /** Nova Sessão: whether a child is among the Presentes marked; with
   * none, its line about the child's rating is left out (#1424). */
  withChild?: boolean
  /** Whether "Já viram?" is here: Editar o pedido asks it in the Limites
   * step (#1505), and keeps only the child's rating in Ajustar. */
  seen?: boolean
}

function SessionSeenAndRating({
  asked,
  child,
  withChild = true,
  seen = true,
}: SessionSeenAndRatingProps) {
  const [unseen, setUnseen] = useState<'' | 'sim'>(
    asked.unseen === false ? '' : 'sim',
  )
  const { form } = SESSIONS
  return (
    <div
      className="contents"
      ref={seen ? controlValues({ [UNSEEN_SHOWN]: 'sim' }) : undefined}
    >
      <SeenAndRating
        seen={
          seen
            ? {
                label: form.seenLabel,
                name: 'sem-ja-visto',
                options: UNSEEN_OPTIONS,
                value: unseen,
                onChange: setUnseen,
              }
            : undefined
        }
        rating={
          child ? (
            <ChildSelect
              people={child.people}
              selected={child.attendees}
              options={CHILD_OPTIONS}
              defaultValue={
                asked.child === undefined || asked.child === false
                  ? ''
                  : String(asked.child)
              }
            />
          ) : withChild ? (
            <RatingElsewhere>{form.ratingByChild}</RatingElsewhere>
          ) : null
        }
      />
    </div>
  )
}

/** `/sessoes/<id>/pedido`: the Presentes, the request and Restrições of
 * an open Session, filled with its current version (#372), or with a new
 * Session's choices that "Continuar nela" brought (#548). It opens on
 * Pedir filme's first step (#1504), its twelve steps filled (#1531), then
 * the summary, a line per step, each back to its step's screen. Saving is a plain POST to
 * `/sessoes/<id>/pedido/enviar`, which redoes the Session with the films
 * that still pass, or comes back here with the refusal in `?erro=`, on
 * the step of its field. `page` is null when the engine cannot run here. */
export function SessionEditScreen({
  id,
  page,
  refusal,
  note,
  programSaved = false,
  step,
}: {
  id: string
  page: SessionEditPage | null
  refusal?: SessionEditRefusal
  /** The note the form came back with from "Salvar como Programa" (#635):
   * a new one fills the form again. */
  note?: string
  programSaved?: boolean
  /** The screen the address names (`?passo=`). */
  step?: StepScreenId
}) {
  const flow = useStepFlow(
    step ?? null,
    refusal ? refusalStep(refusal) : STEPS[0],
  )
  const form = typeof page === 'object' && page !== null ? page : null
  return (
    <SessionFrame
      back={SESSION_EDIT.back}
      backTo={sessionEditBack(id)}
      backAction={
        form && flow.screen !== 'resumo' ? (
          <StepBack flow={{ back: () => flow.go('resumo') }} />
        ) : undefined
      }
    >
      {form === null && (
        <h1 className="text-display font-stretch-condensed">
          {SESSION_EDIT.title}
        </h1>
      )}
      {form === null ? (
        <Alert>{editProblem(page)}</Alert>
      ) : (
        <SessionEditForm
          key={note}
          page={form}
          refusal={refusal}
          programSaved={programSaved}
          flow={flow}
        />
      )}
    </SessionFrame>
  )
}

function editProblem(page: SessionEditPage | null) {
  switch (page) {
    case 'unknown':
      return SESSION_EDIT.unknown
    case 'closed':
      return SESSION_EDIT.closed
    case 'absent':
      return SESSION_EDIT.absent
    default:
      return SESSION_EDIT.unavailable
  }
}

type Page = Exclude<SessionEditPage, string>

/** The page with the child's age out of the Restrições of "Ajustar" when it is the one
 * "por causa de" says (#1116): the box holds it, checked. */
const childShown = (page: Page): Page =>
  page.fields.child !== undefined &&
  page.fields.child === youngestPresent(page.people, page.attendees)?.age
    ? { ...page, fields: { ...page.fields, child: undefined } }
    : page

/** The form's data, read when it comes into the page and at each change
 * of a field: what the summary and the save bar read (#1166). */
function useFormData() {
  const [data, setData] = useState<FormData | null>(null)
  const start = useCallback((form: HTMLFormElement | null) => {
    if (form) setData(new FormData(form))
  }, [])
  const listen = (event: FormEvent<HTMLFormElement>) =>
    setData(new FormData(event.currentTarget))
  return { data, start, listen, read: setData }
}

function SessionEditForm({
  page,
  refusal,
  programSaved,
  flow,
}: {
  page: Page
  refusal?: SessionEditRefusal
  programSaved: boolean
  flow: StepFlow
}) {
  const path = sessionEditPath(page.id)
  const { redoing, onSubmit } = useRedoing()
  const { data, start, listen, read } = useFormData()
  return (
    <MutationForm
      submit={sessionEditSubmit}
      values={{ passo: flow.screen, 'presentes-campo': 'sim' }}
      ref={start}

      action={`${path}/enviar`}
      aria-label={SESSION_EDIT.label}
      className={STEP_FORM}
      onSubmit={onSubmit}
      onChange={listen}
      onKeyDown={stepEnter(flow)}
    >
      {/* Enter in a field of the summary saves the edit: the first submit
          button is the one Enter presses; on a step it goes on. */}
      <button type="submit" hidden>
        {SESSION_EDIT.submit}
      </button>
      {refusal && <Alert>{SESSION_EDIT.refusals[refusal]}</Alert>}
      {/* The step she posts from: "Salvar como Programa" comes back to it
          (#1504). */}

      {/* The Presentes too (#548): a field with nobody checked is refused. */}

      <EditFields
        page={childShown(page)}
        refusal={refusal}
        programSaved={programSaved}
        data={data}
        onData={read}
        redoing={redoing}
        flow={flow}
      />
    </MutationForm>
  )
}

/** What the form asks now, an item each: who is coming, by name, then the
 * request as the night line says it. */
const askedOf = (
  data: FormData,
  people: Page['people'],
  extras: Parameters<typeof requestOf>[1],
) => [
  ...presentOf(data).map(
    (slug) => people.find((p) => p.person === slug)?.name ?? slug,
  ),
  ...requestOf(data, extras),
]

/** What the edit adds to and takes from the request as it came. */
function changedLine(asked: readonly string[], base: readonly string[]) {
  const before = new Set(base)
  const now = new Set(asked)
  return SESSION_EDIT.changed(
    asked.filter((item) => !before.has(item)),
    base.filter((item) => !now.has(item)),
  )
}

/** The save button: the bar's velvet on the summary, the outline beside
 * Continuar on a step (Pedir filme's Recomendar já, #1481). */
function Save({ redoing, step }: { redoing: boolean; step: boolean }) {
  return (
    <button
      type="submit"
      disabled={redoing}
      className={buttonVariants({
        variant: step ? 'option' : 'primary',
        className: step ? undefined : 'ml-auto shrink-0',
      })}
    >
      {SESSION_EDIT.submit}
    </button>
  )
}

/** The save bar, pinned to the window's foot as Nova Sessão's Recomendar
 * (#1166): on the summary, a line of what this edit changes so far,
 * against the form as it came (`asked` now, `base` then; both null before
 * the JavaScript), and Salvar; on a step, Salvar beside Continuar. While
 * it posts, the line says the list is being redone (#1084). */
function SaveBar({
  asked,
  base,
  redoing,
  flow,
}: {
  asked: readonly string[] | null
  base: readonly string[] | null
  redoing: boolean
  flow: StepFlow
}) {
  if (flow.screen !== 'resumo')
    return (
      <div data-action-bar="" className={ACTION_BAR}>
        <StepNav flow={flow} now={<Save redoing={redoing} step />} />
      </div>
    )
  const line = redoing
    ? SESSIONS.editAttendees.redoing
    : asked && base
      ? changedLine(asked, base)
      : ''
  return (
    <div data-action-bar="" className={ACTION_BAR}>
      <div className="flex flex-wrap items-center gap-md">
        <p role="status" className={ACTION_BAR_LINE}>
          {line}
        </p>
        <Save redoing={redoing} step={false} />
      </div>
    </div>
  )
}

/** "Parecido com um filme?", the Parecido step's: with the JavaScript, the
 * Catálogo search and the films taken; before it, the field of ids (the
 * search would post the edit). */
function EditSimilar({
  similar,
  films,
}: {
  similar: readonly string[] | undefined
  /** Null before the JavaScript. */
  films: ReturnType<typeof useChosenFilms> | null
}) {
  const { form } = SESSION_EDIT
  return (
    <AdjustSection id={ADJUST_IDS.similar} title={form.searchFold}>
      {films ? (
        <>
          <SessionFilmLookup
            name="buscar"
            label={form.searchLabel}
            answer={null}
            pick={() => '#'}
            onPick={films.take}
            keep
          />
          <ChosenFilms
            name="parecido"
            label={form.similar}
            empty={form.similarNone}
            films={films.chosen}
            onRemove={films.drop}
            onLabel={films.name}
          />
        </>
      ) : (
        <ActionTextField
          name="parecido"
          label={form.similar}
          hint={form.similarHint}
          defaultValue={similar?.join(', ')}
        />
      )}
    </AdjustSection>
  )
}

type EditFieldsProps = {
  page: Page
  refusal: SessionEditRefusal | undefined
  programSaved: boolean
  /** The form's data, as it stands; null before the JavaScript. */
  data: FormData | null
  /** The list filters changed: the form's data with them. */
  onData: (data: FormData) => void
  redoing: boolean
  flow: StepFlow
}

/** The request's state: the Painel, the films of the Parecido, what the
 * form asks now and what it asked as it came, for the save bar. */
function useAsked(page: Page, data: FormData | null) {
  const asked = page.fields
  const panel = usePanel(page.sliders, asked.panel, asked.moods, () =>
    startingTags(asked, page.popularTags),
  )
  const films = useChosenFilms(asked.similar?.join(','))
  const similarLabels = films.chosen.map((film) => film.label ?? film.id)
  const extras = {
    steps: movedSteps(page.sliders, panel.steps),
    tags: tagsSummary(panel.chips.chips),
    similar: similarLabels,
  }
  const now = data && askedOf(data, page.people, extras)
  // The form as it came: the first reading of it, before the list
  // filters the Cartaz filled in, which this edit puts in (#1221).
  const [base, setBase] = useState<readonly string[] | null>(null)
  if (base === null && data !== null && now !== null)
    setBase(
      page.filled
        ? askedOf(
            withListsOf(data, {
              ...asked,
              // Each one, also when it was none (the wire drops an
              // undefined field).
              filters: page.filled.before.filters,
              onlyTags: page.filled.before.onlyTags,
            }),
            page.people,
            extras,
          )
        : now,
    )
  return { panel, films, similarLabels, now, base }
}

type SessionEditAsked = ReturnType<typeof useAsked>

/** The summary's lines, as the form holds it now: Pedir filme's, with the
 * kind the Session keeps (it is shown, not posted). */
function useLines(
  page: Page,
  data: FormData | null,
  similar: string[],
  extras: { panel: readonly string[]; tags: readonly string[] },
) {
  const { learned } = useLearned(
    data ? listStateOf(fieldsOf(data), SESSION_PARAMS) : {},
  )
  if (data === null) return null
  const { household, offered } = page.ours
  const lines = stepLines(data, {
    people: page.people,
    services: (offered ?? []).map((s) => ({ id: s.id, name: s.name ?? null })),
    householdServices: household?.services.map((s) => s.name ?? String(s.id)),
    similar,
    ...extras,
    label: page.lists
      ? knownLabelIn(
          listGroups(
            page.lists,
            listStateOf(fieldsOf(data), SESSION_PARAMS),
            learned,
          ),
        )
      : undefined,
  })
  return {
    ...lines,
    tipo: SESSIONS.form.kinds[page.kind === 'show' ? 'serie' : 'filme'],
  }
}

type SessionEditStepsProps = {
  page: Page
  flow: StepFlow
  filters: RequestFilters
}

/** Quem, Filme ou série (the Session's, read only), Clima, Parecido,
 * Quanto tempo and Onde assistir: Pedir filme's first steps (#1480,
 * #1531), filled. */
function SessionEditFirstSteps({
  page,
  flow,
  filters,
  films,
}: SessionEditStepsProps & { films: SessionEditAsked['films'] }) {
  const asked = page.fields
  const live = useHydrated()
  const { steps } = REQUEST_STEPS
  return (
    <>
      <StepScreen id="quem" flow={flow} title={steps.quem.title}>
        <AttendeeOptions people={page.people} selected={page.attendees} bare />
      </StepScreen>
      <StepScreen id="tipo" flow={flow} title={steps.tipo.title}>
        <Kind kind={page.kind} fixed />
      </StepScreen>
      <StepScreen
        id="clima"
        flow={flow}
        title={steps.clima.title}
        lead={REQUEST_STEPS.clima.lead(filters.state.moods)}
      >
        <MoodStep
          moods={chipMoods(page.sliders, page.moods)}
          chosen={asked.moods}
          filters={filters.state}
          onFilters={filters.apply}
        />
      </StepScreen>
      <StepScreen
        id="parecido"
        flow={flow}
        title={steps.parecido.title}
        lead={steps.parecido.lead}
      >
        <EditSimilar similar={asked.similar} films={live ? films : null} />
        <FilterGroups filters={filters} ids={['people']} />
      </StepScreen>
      <TimeAndServices
        flow={flow}
        asked={asked}
        filters={filters}
        choice={page.ours}
        sendHousehold
      />
    </>
  )
}

/** The Limites, and the Galeria's filters: Gênero e época, Origem e
 * prêmios and Tags (#1531). */
function SessionEditMiddleSteps({
  page,
  flow,
  filters,
  panel,
}: SessionEditStepsProps & { panel: SessionEditAsked['panel'] }) {
  const asked = page.fields
  const live = useHydrated()
  const { steps } = REQUEST_STEPS
  return (
    <>
      <StepScreen
        id="limites"
        flow={flow}
        title={steps.limites.title}
        lead={steps.limites.lead}
      >
        <NightNo asked={asked} />
        <PresentChild
          people={page.people}
          selected={page.attendees}
          off={asked.child === false}
        />
        <SessionSeenAndRating
          asked={asked}
          seen={false}
          child={{ people: page.people, attendees: page.attendees }}
        />
        <Popularity asked={asked} />
        <Triggers asked={asked} />
        <ListsOnly asked={asked} />
      </StepScreen>
      <StepScreen
        id="genero"
        flow={flow}
        title={steps.genero.title}
        lead={steps.genero.lead}
      >
        <GenreAndEra asked={asked} filters={filters} />
      </StepScreen>
      <StepScreen
        id="origem"
        flow={flow}
        title={steps.origem.title}
        lead={steps.origem.lead}
      >
        <FilterGroups filters={filters} ids={ORIGIN_GROUPS} />
        <OriginExtras asked={asked} />
      </StepScreen>
      <StepScreen
        id="tags"
        flow={flow}
        title={steps.tags.title}
        lead={steps.tags.lead}
      >
        <TagPicker
          popular={page.popularTags}
          chips={panel.chips}
          search={searchTagsFor}
          live={live}
          hint={TAG_PICKER.stepHint}
        />
        <FilterGroups filters={filters} ids={['tags']} />
      </StepScreen>
    </>
  )
}

/** The Painel without Novo ↔ Clássico, and the Grupo: how many films and
 * the Série na ordem (#1531). */
function SessionEditLastSteps({
  page,
  flow,
  panel,
  data,
}: Omit<SessionEditStepsProps, 'filters'> & {
  panel: SessionEditAsked['panel']
  data: FormData | null
}) {
  const asked = page.fields
  const { steps } = REQUEST_STEPS
  return (
    <>
      <StepScreen
        id="painel"
        flow={flow}
        title={steps.painel.title}
        lead={steps.painel.lead}
      >
        <PanelSliders
          sliders={withListSize(page.sliders, listSizeOf(data))}
          steps={panel.steps}
          onStep={panel.setStep}
        />
      </StepScreen>
      <StepScreen
        id="grupo"
        flow={flow}
        title={steps.grupo.title}
        lead={steps.grupo.lead}
      >
        <ListCount asked={asked} />
        <SeriesOrder asked={asked} />
      </StepScreen>
    </>
  )
}

/** The summary: the line the Cartaz's words filled, the steps she set,
 * the words and "Salvar como Programa", then the steps left folded. */
function Summary({
  page,
  flow,
  lines,
  save,
}: {
  page: Page
  flow: StepFlow
  lines: ReturnType<typeof useLines>
  save: ReactNode
}) {
  // The words and "Salvar como Programa" after the steps she set, above
  // the pinned bar (#1593).
  const words = (
    <ActionTextField
      name="pedido"
      label={SESSION_EDIT.words}
      hint={SESSION_EDIT.wordsHint}
      defaultValue={page.fields.request}
    />
  )
  return (
    <StepScreen
      id="resumo"
      flow={flow}
      title={SESSION_EDIT.title}
      lead={SESSION_EDIT.lead}
    >
      {page.filled && (
        <p className="text-pretty text-fg">
          {SESSION_EDIT.filled(page.filled.words)}
        </p>
      )}
      {lines ? (
        <StepSummary lines={lines} onGo={flow.go}>
          {words}
          {save}
        </StepSummary>
      ) : (
        <>
          {words}
          {save}
        </>
      )}
    </StepScreen>
  )
}

/** The request as Pedir filme's twelve steps (#1480, #1531), each filled,
 * then the summary; and the save bar. */
function EditFields({
  page,
  refusal,
  programSaved,
  data,
  onData,
  redoing,
  flow,
}: EditFieldsProps) {
  const asked = page.fields
  const { panel, films, similarLabels, now, base } = useAsked(page, data)
  const lines = useLines(page, data, similarLabels, {
    panel: movedSteps(
      withListSize(page.sliders, listSizeOf(data)),
      panel.steps,
    ),
    tags: tagsSummary(panel.chips.chips),
  })
  const filters = useRequestFilters({
    lists: page.lists,
    initial: sessionListState(asked),
    moods: data?.getAll('climas').map(String) ?? asked.moods ?? [],
    onChange: onData,
  })
  return (
    <>
      {filters.fields}
      <SessionEditFirstSteps
        page={page}
        flow={flow}
        filters={filters}
        films={films}
      />
      <SessionEditMiddleSteps
        page={page}
        flow={flow}
        filters={filters}
        panel={panel}
      />
      <SessionEditLastSteps page={page} flow={flow} panel={panel} data={data} />
      <Summary
        page={page}
        flow={flow}
        lines={lines}
        save={<SaveProgram refusal={refusal} saved={programSaved} />}
      />
      <StepCount
        screen={flow.screen}
        data={data}
        path={`${sessionEditPath(page.id)}/contar`}
        show={page.kind === 'show'}
      />
      <SaveBar asked={now} base={base} redoing={redoing} flow={flow} />
    </>
  )
}
