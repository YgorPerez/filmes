import type { Submit } from './mutation-submit'
import { controlValues } from '#/content/form-fields'
import { useState, type ReactNode } from 'react'
import type { HouseholdDefaults } from '#/content/household-defaults'
import { MAX_CHILD_AGE, MOOD_SEAT } from '#/content/session-request'
import type { DefaultsChoices } from '#/platform/household-defaults'
import { DjPanel, PanelButton, usePanel } from './dj-panel'
import { chipMoods } from './dj-panel-moods'
import { HOUSEHOLD_DEFAULTS } from './household-defaults.copy'
import { buttonClass } from './ds/button-class'
import { FilterFields } from './ds/filter-fields'
import { FILTER_SHEET } from './ds/filter-sheet.copy'
import { cycle, type FilterState } from './ds/filter-state'
import { TriChip } from './ds/tri-chip'
import { useHydrated } from './mutation-submit'
import { Option } from './ds/option'
import { ValidatedForm } from './post-form'
import { SelectField, ActionTextField } from './person-parts'
import { ONLY_OURS } from './only-ours.copy'
import { movedSteps } from './preset-summary'
import { SESSIONS } from './sessions.copy'
import { BusyLabel } from './ds/busy-label'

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
  mutation: Submit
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
