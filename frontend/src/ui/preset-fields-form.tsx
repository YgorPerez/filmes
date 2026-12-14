import { type FilterState, FILTER_SHEET, cycle } from './ds/filter-state'
import type { Submit as SubmitAction } from './mutation-submit'
import { useHydrated, ValidatedForm } from './post-form'
import { controlValues, STALE_SESSIONS } from './session-actions'
import { SESSIONS } from './billboard-lines'
import { useState, type ReactNode, useEffect } from 'react'
import {
  type HouseholdDefaults,
  MAX_CHILD_AGE,
  MOOD_SEAT,
  type Uncounted,
  type RequestCount,
} from '#/content/session-request'
import type { DefaultsChoices } from '#/platform/households'
import { DjPanel, PanelButton, usePanel } from './adjust'
import { chipMoods, HOUSEHOLD_DEFAULTS } from './household-settings'
import { buttonClass } from './ds/button-class'
import { FilterFields } from './ds/filter-fields'
import { TriChip } from './ds/chip'
import { Option } from './ds/option'
import { SelectField, ActionTextField } from './person-parts'
import {
  movedSteps,
  ONLY_OURS,
  listSizeOf,
  type StepScreenId,
  REQUEST_STEPS,
} from './request-summary'
import { BusyLabel, AppLink } from './ds/button'
import {
  sessionCountSubmit,
  sessionEditCountSubmit,
} from '#/content/session-mutations'
import { cx } from './ds/cx'
import { Icon } from './ds/icons'
import type { StaleSession } from '@filmes/engine'
import { PENDING_FEEDBACK_PATH, feedbackPath } from '#/content/paths'

// The form of what a Programa marks: a Casa's Padrões (#489) and a
// Programa on Meu gosto (#1154) are the same fields.
// The fields are Nova Sessão's, with its names, so the server reads them as
// it reads that form; the Painel's sliders too (#505), each at the saved
// step. Só o que temos (#500) shows once the Casa has Serviços, or is
// already marked: it takes the Casa's. The Climas are one row of
// three-state chips (#1040): included is a Clima the Session starts with,
// excluded is "Nada de"; before the script, each its two boxes. The Painel
// is the one Nova Sessão had before "Ajustar" (#1157): "Ajustar o Painel"
// with the steps off the default beside it, a sheet on a phone. `id` leads each id in the form, as a page
// may hold several.

const copy = HOUSEHOLD_DEFAULTS

const form = SESSIONS.form

const pills = 'flex flex-wrap gap-sm'

const grid = 'grid grid-cols-1 gap-lg sm:grid-cols-2'

const CHILD_OPTIONS = [
  { value: '', label: form.childNone },
  { value: '0', label: form.childNoAge },
  ...Array.from({ length: MAX_CHILD_AGE }, (_, i) => ({
    value: String(i + 1),
    label: form.childAge(i + 1),
  })),
]

const text = (value: number | string | undefined) =>
  value === undefined ? undefined : String(value)

const MOODS = 'moods'

/** The Padrões' Climas as the chips hold them. */
const moodState = (defaults: HouseholdDefaults): FilterState => {
  const values: Record<string, 'include' | 'exclude'> = {}
  for (const mood of defaults.moods ?? []) values[mood] = 'include'
  for (const mood of defaults.noMoods ?? []) values[mood] = 'exclude'
  return Object.keys(values).length === 0 ? {} : { [MOODS]: values }
}

const moodField = (_: string, side: 'include' | 'exclude') =>
  side === 'include' ? 'climas' : 'sem-climas'

/** The Climas in one row of three-state chips: a tap starts the Session
 * with it, two take it out ("Nada de"). A Clima that cannot be "Nada de"
 * (`noMoods` leaves it out) goes back to free on its second tap. Before
 * the script, each Clima's two boxes. */
function MoodChips({
  id,
  moods,
  noMoods,
  defaults,
}: {
  id: string
  moods: readonly string[]
  noMoods: readonly string[]
  defaults: HouseholdDefaults
}) {
  const live = useHydrated()
  const [state, setState] = useState(() => moodState(defaults))
  const options = [...new Set([...moods, ...noMoods])].map((mood) => ({
    value: mood,
    label: mood,
  }))
  if (!live)
    return (
      <FilterFields
        groups={[{ id: MOODS, title: copy.moods, options }]}
        filters={state}
        nameOf={() => MOOD_SEAT}
      />
    )
  const tap = (mood: string) => {
    const next = cycle(state, MOODS, mood)
    setState(
      next[MOODS]?.[mood] === 'exclude' && !noMoods.includes(mood)
        ? cycle(next, MOODS, mood)
        : next,
    )
  }
  return (
    <div
      role="group"
      aria-labelledby={`${id}-climas`}
      className="flex flex-col gap-xs"
    >
      <span id={`${id}-climas`} className="font-display text-field-label">
        {copy.moods}
      </span>
      <span className="text-meta text-ink-2">{FILTER_SHEET.hint}</span>
      <div className={pills}>
        {options.map(({ value: mood }) => (
          <MoodChip
            key={mood}
            mood={mood}
            on={state[MOODS]?.[mood]}
            onCycle={() => tap(mood)}
          />
        ))}
      </div>
    </div>
  )
}

/** One Clima's chip, and the field it posts once it is on. */
function MoodChip({
  mood,
  on,
  onCycle,
}: {
  mood: string
  on: 'include' | 'exclude' | undefined
  onCycle: () => void
}) {
  return (
    <span
      className="contents"
      ref={on ? controlValues({ [moodField(mood, on)]: mood }) : undefined}
    >
      <TriChip label={mood} state={on ?? 'none'} onCycle={onCycle} />
    </span>
  )
}

/** The Restrições that go on or off. Só o que temos shows when the Casa
 * has Serviços, or the Padrões already have it. */
function DefaultsToggles({
  defaults,
  hasServices,
}: {
  defaults: HouseholdDefaults
  hasServices: boolean
}) {
  return (
    <>
      <div className={pills}>
        <Option name="sem-ja-visto" defaultChecked={defaults.unseen}>
          {form.unseen}
        </Option>
        <Option name="sem-lento" defaultChecked={defaults.noSlow}>
          {form.noSlow}
        </Option>
        <Option name="sem-tristeza" defaultChecked={defaults.noSad}>
          {form.noSad}
        </Option>
      </div>
      {(hasServices || defaults.onlyOurs) && (
        <div className="flex flex-wrap items-center gap-x-md gap-y-xs">
          <Option
            name="so-o-que-temos"
            defaultChecked={defaults.onlyOurs !== undefined}
          >
            {ONLY_OURS.chip}
          </Option>
          <span className="text-meta text-ink-2">
            {ONLY_OURS.householdLead}
          </span>
        </div>
      )}
    </>
  )
}

/** The Restrições with a value: the child, the duration, the years, the
 * language. */
function DefaultsFields({ defaults }: { defaults: HouseholdDefaults }) {
  const year = { type: 'number', min: 1870, max: 2100 } as const
  return (
    <div className={grid}>
      <SelectField
        name="crianca"
        label={form.child}
        options={CHILD_OPTIONS}
        defaultValue={text(defaults.child) ?? ''}
      />
      <ActionTextField
        name="duracao"
        type="number"
        min={1}
        label={form.duration}
        hint={form.durationHint}
        defaultValue={text(defaults.maxDuration)}
      />
      <ActionTextField
        name="desde"
        {...year}
        label={form.since}
        hint={form.yearHint}
        defaultValue={text(defaults.since)}
      />
      <ActionTextField
        name="ate"
        {...year}
        label={form.until}
        hint={form.yearHint}
        defaultValue={text(defaults.until)}
      />
      <ActionTextField
        name="idioma"
        label={form.language}
        hint={form.languageHint}
        defaultValue={defaults.language}
      />
    </div>
  )
}

/** The Painel at the Casa's steps (#505), as Nova Sessão's (#1040): the
 * button with the steps off the default beside it, and the panel, a sheet
 * on a phone. A Clima that is a step of a slider (conhecido) starts the
 * slider there and has no chip. */
function PanelGroup({
  id,
  choices,
  defaults,
}: {
  id: string
  choices: DefaultsChoices
  defaults: HouseholdDefaults
}) {
  const live = useHydrated()
  const panel = usePanel(choices.sliders, defaults.panel, defaults.moods)
  if (choices.sliders.length === 0) return null
  return (
    <>
      <PanelButton
        panel={`${id}-painel`}
        summary={movedSteps(choices.sliders, panel.steps)}
        onOpen={live ? panel.onOpen : undefined}
      />
      <DjPanel
        id={`${id}-painel`}
        sliders={choices.sliders}
        panel={panel}
        live={live}
        level={3}
      />
    </>
  )
}

/** The form: `defaults` marked, posted to `action`. `children` go first
 * (a name, hidden fields); `submit` is the button's words, idle and busy. */
export function PresetFieldsForm({
  values,
  id,
  mutation,
  action,
  label,
  defaults,
  choices,
  hasServices = false,
  submit,
  children,
}: {
  id: string
  values?: Record<string, string>
  mutation: SubmitAction
  action: string
  label: string
  defaults: HouseholdDefaults
  choices: DefaultsChoices
  /** The Casa has Serviços: Só o que temos can be marked (#500). */
  hasServices?: boolean
  submit: { idle: string; busy: string }
  children?: ReactNode
}) {
  return (
    <ValidatedForm
      submit={mutation}
      values={values}
      action={action}
      label={label}
      className="flex flex-col gap-xl"
    >
      {(busy) => (
        <>
          {children}
          <MoodChips
            id={id}
            moods={chipMoods(choices.sliders, choices.moods)}
            noMoods={choices.noMoods}
            defaults={defaults}
          />
          <PanelGroup id={id} choices={choices} defaults={defaults} />
          <DefaultsToggles defaults={defaults} hasServices={hasServices} />
          <DefaultsFields defaults={defaults} />
          <button
            type="submit"
            disabled={busy}
            className={buttonClass({
              variant: 'secondary',
              className: 'self-start',
            })}
          >
            <BusyLabel busy={busy} label={submit.idle} pending={submit.busy} />
          </button>
        </>
      )}
    </ValidatedForm>
  )
}

const number = (n: number) => n.toLocaleString('pt-BR')

type Noun = { one: string; many: string; none: string; few: string }

const FILMS: Noun = {
  one: 'filme',
  many: 'filmes',
  none: 'Nenhum filme',
  few: 'poucos filmes',
}
const SHOWS: Noun = {
  one: 'série',
  many: 'séries',
  none: 'Nenhuma série',
  few: 'poucas séries',
}

const nounOf = (show: boolean) => (show ? SHOWS : FILMS)

/** "os serviços, a idade da criança e o Parecido". */
const listed = (items: readonly string[]) =>
  items.length <= 1
    ? (items[0] ?? '')
    : `${items.slice(0, -1).join(', ')} e ${items.at(-1)}`

/** "A, B ou C", for the steps to loosen. */
const either = (items: readonly string[]) =>
  items.length <= 1
    ? (items[0] ?? '')
    : `${items.slice(0, -1).join(', ')} ou ${items.at(-1)}`

const LIVE_COUNT = {
  /** "312 filmes passam", "1 série passa", "Nenhum filme passa". */
  passing: (n: number, noun: Noun) =>
    n === 0
      ? `${noun.none} passa`
      : n === 1
        ? `1 ${noun.one} passa`
        : `${number(n)} ${noun.many} passam`,
  /** What the number leaves out, after it. */
  without: (parts: readonly Uncounted[]) =>
    parts.length === 0
      ? ''
      : `, sem contar ${listed(parts.map((part) => LIVE_COUNT.parts[part]))}`,
  parts: {
    services: 'os serviços',
    child: 'a idade da criança',
    themes: 'os temas tirados',
    lists: 'as listas de vocês',
    similar: 'o Parecido',
  } satisfies Record<Uncounted, string>,
  /** The count the engine could not give. */
  unknown: 'Não deu para contar os filmes agora.',
  /** Few pass: fewer than the list asks, or under the floor. */
  few: (n: number, asked: number, noun: Noun) =>
    n === 0
      ? `Assim não sobra ${noun.none.toLowerCase()}.`
      : n < asked
        ? `Sobram ${noun.few}: só ${number(n)}, e a lista pede ${number(asked)}.`
        : `Sobram ${noun.few}: só ${number(n)}.`,
  /** The steps to loosen, by their summary's word. */
  loosen: (steps: readonly string[]) =>
    steps.length === 0 ? '' : ` Afrouxe ${either(steps)}.`,
} as const

// Pedir filme's live count (#1634): the form, as it is now, posted to `/sessoes/nova/contar` a beat after the last
// tap, while a screen that shows the count is open. The last answer stays while the next comes (`stale`), so the line
// goes italic instead of spinning.

/** Where the form goes to be counted. */
const COUNT_PATH = '/sessoes/nova/contar'

/** How long the count waits after the last tap. */
const COUNT_DELAY = 300

/** The fields that never change the count: the screen she is on and the
 * sentence, which only Ler reads. */
const IGNORED = new Set(['passo', 'pedido'])

/** The form's fields as a body; the same fields, the same key. */
function countBodyOf(data: FormData): string {
  const body = new URLSearchParams()
  for (const [name, value] of data)
    if (typeof value === 'string' && !IGNORED.has(name))
      body.append(name, value)
  return body.toString()
}

/** A failure reads as a count the engine could not give. */
const FAILED: RequestCount = { total: null, uncounted: [], narrowing: [] }

/** The count of the form `data` while `on`, asked at `path` (Editar o
 * pedido's own, #1640): the last answer (null before the first) and
 * whether the form changed since. */
function useLiveCount(data: FormData | null, on: boolean, path?: string) {
  const [answer, setAnswer] = useState<{
    key: string
    count: RequestCount
  } | null>(null)
  const key = data === null ? null : countBodyOf(data)
  useEffect(() => {
    if (!on || key === null) return
    const stale = new AbortController()
    const timer = setTimeout(() => {
      const fields = new FormData()
      for (const [name, value] of new URLSearchParams(key))
        fields.append(name, value)
      const count = path ? sessionEditCountSubmit : sessionCountSubmit
      count(path ?? COUNT_PATH, fields, { signal: stale.signal })
        .then((result) =>
          'value' in result && result.value && 'total' in result.value
            ? result.value
            : FAILED,
        )
        .then(
          (count) => {
            if (!stale.signal.aborted) setAnswer({ key, count })
          },
          () => {
            if (!stale.signal.aborted) setAnswer({ key, count: FAILED })
          },
        )
    }, COUNT_DELAY)
    return () => {
      stale.abort()
      clearTimeout(timer)
    }
  }, [key, on, path])
  return {
    count: answer?.count ?? null,
    stale: answer !== null && answer.key !== key,
  }
}

// Pedir filme's live count (#1634, map #1503): under each step that narrows the list, and on the Resumo, how many
// films pass with what is set so far, and the warning when few do, with the steps to loosen. It came back from the
// Ajustar sheet (#1424) that the steps (#1531) took away. No spinner: the last count stays, in italics, while the
// next comes. Without the JavaScript there is no count.

/** Under this many, the list is short whatever it asks: the count is a
 * bound (the Restrições it cannot read take more out). */
const FEW_FLOOR = 20

/** The screens that show the count: the steps that narrow, the Resumo. */
const COUNTED_SCREENS: readonly StepScreenId[] = [
  'clima',
  'parecido',
  'tempo',
  'onde',
  'limites',
  'genero',
  'origem',
  'tags',
  'resumo',
]

/** The warning of few: how many, and the steps set to loosen. */
function Few({
  count,
  total,
  asked,
  show,
}: {
  count: RequestCount
  total: number
  asked: number
  show: boolean
}) {
  const steps = count.narrowing.map((step) => REQUEST_STEPS.steps[step].line)
  return (
    <p className="flex items-start gap-2.5 rounded-md border border-error bg-raised px-3.5 py-3 text-body-m text-pretty text-fg">
      <Icon name="alert" size={20} className="mt-px shrink-0 text-error" />
      <span className="min-w-0">
        {LIVE_COUNT.few(total, asked, nounOf(show))}
        {LIVE_COUNT.loosen(steps)}
      </span>
    </p>
  )
}

/** The count's line: "312 filmes passam, sem contar a duração", the
 * warning under it when few pass, or that it could not count. Nothing
 * before the first answer. */
function LiveCount({
  count,
  stale,
  asked,
  show,
}: {
  /** The last answer; null before the first. */
  count: RequestCount | null
  /** The form changed since that answer: the line goes italic. */
  stale: boolean
  /** How many films the list asks. */
  asked: number
  /** Séries de TV: the line counts series. */
  show: boolean
}) {
  const total = count?.total ?? null
  return (
    <div
      aria-live="polite"
      aria-busy={stale}
      className={cx(
        'flex flex-col gap-sm',
        // In italics, not faded: faded text fails the contrast check.
        stale && 'italic',
      )}
    >
      {count !== null && (
        <p className="text-meta text-fg-2">
          {total === null
            ? LIVE_COUNT.unknown
            : `${LIVE_COUNT.passing(total, nounOf(show))}${LIVE_COUNT.without(count.uncounted)}.`}
        </p>
      )}
      {count !== null &&
        total !== null &&
        total < Math.max(asked, FEW_FLOOR) && (
          <Few count={count} total={total} asked={asked} show={show} />
        )}
    </div>
  )
}

/** The count of the form as `data` holds it, on the screens that show it.
 * Editar o pedido (#1640) asks its own `path` and says the Session's kind
 * (`show`), which its form does not post. */
export function StepCount({
  screen,
  data,
  path,
  show,
}: {
  screen: StepScreenId
  data: FormData | null
  path?: string
  show?: boolean
}) {
  const on = COUNTED_SCREENS.includes(screen)
  const { count, stale } = useLiveCount(data, on, path)
  if (!on) return null
  return (
    <LiveCount
      count={count}
      stale={stale}
      asked={listSizeOf(data)}
      show={show ?? data?.get('tipo') === 'serie'}
    />
  )
}

// Como foi? on step 1 of Pedir filme (#1655): one thin line, not the cards, which Hoje shows (`stale-sessions.tsx`)
// and which pushed Quem down. One Sessão asks how it went and leads to its Feedback; more lead to the Sessões left to
// tell.

const LINK =
  'font-semibold text-brand-ink underline underline-offset-2 hover:no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink'

/** The line; nothing without a stale Sessão. */
export function StaleLine({
  sessions,
  today,
}: {
  sessions: readonly StaleSession[]
  today: string | null
}) {
  const [first] = sessions
  if (first === undefined) return null
  const { title, line } = STALE_SESSIONS
  const one = sessions.length === 1
  return (
    <p className="text-meta text-pretty text-fg-2">
      {one
        ? title(first.tonight?.title ?? null, first.date, today)
        : line.count(sessions.length)}{' '}
      <AppLink
        href={one ? feedbackPath(first.id) : PENDING_FEEDBACK_PATH}
        className={LINK}
      >
        {one ? line.tell : line.all}
      </AppLink>
    </p>
  )
}
