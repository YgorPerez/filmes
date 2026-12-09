import type {
  HouseholdDefaults,
  HouseholdDefaultsRefusal,
} from '#/content/household-defaults'
import { householdDefaultsPath } from '#/content/household-defaults'
import { MAX_CHILD_AGE } from '#/content/session-request'
import { useState } from 'react'
import type { DefaultsChoices } from '#/platform/household-defaults'
import { DjPanel, PanelButton, usePanel } from './dj-panel'
import { chipMoods } from './dj-panel-moods'
import { HOUSEHOLD_DEFAULTS } from './household-defaults.copy'
import { buttonClass } from './ds/button-class'
import { FilterFields } from './ds/filter-fields'
import { FILTER_SHEET } from './ds/filter-sheet.copy'
import { cycle, type FilterState } from './ds/filter-state'
import { TriChip } from './ds/tri-chip'
import { useHydrated } from './kit/fetch-form'
import { FoldRow } from './kit/fold-row'
import { Option } from './kit/option'
import { PostForm } from './kit/post-form'
import { Alert, Notice } from './kit/status'
import { SelectField, TextField } from './person-parts'
import { ONLY_OURS } from './only-ours.copy'
import { movedSteps, presetSummary } from './preset-summary'
import { SESSIONS } from './sessions.copy'

// A Casa's Padrões (#489), a section of the Casa page: what a Session started
// from the Casa marks, in one line, and the form that changes it, folded.
// The fields are Nova Sessão's, with its names, so the server reads them as
// it reads that form; the Painel's sliders too (#505), each at the Casa's
// step, so a Session started from the Casa starts its Painel there. Só o
// que temos (#500) shows once the Casa has Serviços, or is already a
// default: it takes the Casa's. The Climas are one row of three-state
// chips (#1040): included is a Clima the Session starts with, excluded is
// "Nada de"; before the script, each its two boxes. The Painel is the
// one Nova Sessão had before "Ajustar" (#1157): "Ajustar o Painel" with the steps off the default beside it,
// a sheet on a phone.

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
  moods,
  noMoods,
  defaults,
}: {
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
        nameOf={moodField}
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
      aria-labelledby="padroes-climas"
      className="flex flex-col gap-xs"
    >
      <span id="padroes-climas" className="font-display text-field-label">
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
    <span className="contents">
      <TriChip label={mood} state={on ?? 'none'} onCycle={onCycle} />
      {on && <input type="hidden" name={moodField(mood, on)} value={mood} />}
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
      <TextField
        name="duracao"
        type="number"
        min={1}
        label={form.duration}
        hint={form.durationHint}
        defaultValue={text(defaults.maxDuration)}
      />
      <TextField
        name="desde"
        {...year}
        label={form.since}
        hint={form.yearHint}
        defaultValue={text(defaults.since)}
      />
      <TextField
        name="ate"
        {...year}
        label={form.until}
        hint={form.yearHint}
        defaultValue={text(defaults.until)}
      />
      <TextField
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
  choices,
  defaults,
}: {
  choices: DefaultsChoices
  defaults: HouseholdDefaults
}) {
  const live = useHydrated()
  const panel = usePanel(choices.sliders, defaults.panel, defaults.moods)
  if (choices.sliders.length === 0) return null
  return (
    <>
      <PanelButton
        panel="padroes-painel"
        summary={movedSteps(choices.sliders, panel.steps)}
        onOpen={live ? panel.onOpen : undefined}
      />
      <DjPanel
        id="padroes-painel"
        sliders={choices.sliders}
        panel={panel}
        live={live}
        level={3}
      />
    </>
  )
}

function DefaultsForm({
  slug,
  defaults,
  choices,
  hasServices,
}: {
  slug: string
  defaults: HouseholdDefaults
  choices: DefaultsChoices
  hasServices: boolean
}) {
  return (
    <PostForm
      action={householdDefaultsPath(slug)}
      label={copy.edit}
      className="flex flex-col gap-xl"
    >
      {(busy) => (
        <>
          <MoodChips
            moods={chipMoods(choices.sliders, choices.moods)}
            noMoods={choices.noMoods}
            defaults={defaults}
          />
          <PanelGroup choices={choices} defaults={defaults} />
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
            {busy ? copy.submitting : copy.submit}
          </button>
        </>
      )}
    </PostForm>
  )
}

/** The Padrões of the Casa `slug`. `choices` is null when the engine
 * cannot give the Climas: the line stays, the form does not. */
export function HouseholdDefaultsSection({
  slug,
  defaults,
  choices,
  hasServices = false,
  saved = false,
  refusal,
}: {
  slug: string
  defaults: HouseholdDefaults
  choices: DefaultsChoices | null
  /** The Casa has Serviços: Só o que temos can be a default (#500). */
  hasServices?: boolean
  saved?: boolean
  refusal?: HouseholdDefaultsRefusal
}) {
  const summary = presetSummary(defaults, choices?.sliders)
  return (
    <section
      id="padroes"
      aria-labelledby="padroes-titulo"
      className="flex scroll-mt-2xl flex-col gap-lg rounded-card border border-rule bg-surface p-xl"
    >
      <div className="flex flex-col gap-xs">
        <h2 id="padroes-titulo" className="font-display text-title">
          {copy.title}
        </h2>
        <p className="text-meta text-ink-2">{copy.lead}</p>
      </div>
      {saved && <Notice>{copy.saved}</Notice>}
      {refusal && <Alert>{copy.refusals[refusal]}</Alert>}
      <p className="font-medium text-pretty">{summary || copy.none}</p>
      {choices === null ? (
        <Alert>{copy.unavailable}</Alert>
      ) : (
        <FoldRow summary={copy.edit} open={refusal !== undefined}>
          <DefaultsForm
            slug={slug}
            defaults={defaults}
            choices={choices}
            hasServices={hasServices}
          />
        </FoldRow>
      )}
    </section>
  )
}
