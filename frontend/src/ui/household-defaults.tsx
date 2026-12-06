import type {
  HouseholdDefaults,
  HouseholdDefaultsRefusal,
} from '#/content/household-defaults'
import { householdDefaultsPath } from '#/content/household-defaults'
import { MAX_CHILD_AGE } from '#/content/session-request'
import type { PanelSlider } from '@filmes/engine'
import { useState } from 'react'
import type { DefaultsChoices } from '#/platform/household-defaults'
import { SliderRow } from './dj-panel'
import { HOUSEHOLD_DEFAULTS } from './household-defaults.copy'
import { buttonVariants } from './kit/button-variants'
import { FoldRow } from './kit/fold-row'
import { Option } from './kit/option'
import { PostForm } from './kit/post-form'
import { Alert, Notice } from './kit/status'
import { SelectField, TextField } from './person-parts'
import { presetSummary } from './preset-summary'
import { SESSIONS } from './sessions.copy'

// A Casa's Padrões (#489), a section of the Casa page: what a Session started
// from the Casa marks, in one line, and the form that changes it, folded.
// The fields are Nova Sessão's, with its names, so the server reads them as
// it reads that form; the Painel's sliders too (#505), each at the Casa's
// step, so a Session started from the Casa starts its Painel there.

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

/** A group of Clima chips, `name` the form's field. */
function MoodGroup({
  name,
  label,
  moods,
  chosen,
}: {
  name: string
  label: string
  moods: readonly string[]
  chosen: readonly string[] | undefined
}) {
  const checked = new Set(chosen)
  return (
    <div
      role="group"
      aria-labelledby={`padroes-${name}`}
      className="flex flex-col gap-xs"
    >
      <span id={`padroes-${name}`} className="font-display text-field-label">
        {label}
      </span>
      <div className={pills}>
        {moods.map((mood) => (
          <Option
            key={mood}
            name={name}
            value={mood}
            defaultChecked={checked.has(mood)}
          >
            {mood}
          </Option>
        ))}
      </div>
    </div>
  )
}

/** The Painel's sliders at the Casa's steps (#505). The Climas that are
 * a slider's step stay chips above, as the other Climas. */
function PanelGroup({
  sliders,
  panel,
}: {
  sliders: readonly PanelSlider[]
  panel: Readonly<Record<string, number>> | undefined
}) {
  const [steps, setSteps] = useState(() => ({ ...panel }))
  if (sliders.length === 0) return null
  const onStep = (slider: string, step: number) =>
    setSteps((now) => ({ ...now, [slider]: step }))
  return (
    <fieldset className="flex flex-col gap-lg">
      <legend className="mb-sm font-display text-field-label">
        {copy.panel}
      </legend>
      {sliders.map((slider) => (
        <SliderRow
          key={slider.name}
          slider={slider}
          step={steps[slider.name] ?? slider.defaultStep}
          ends={[]}
          onStep={onStep}
        />
      ))}
    </fieldset>
  )
}

function DefaultsForm({
  slug,
  defaults,
  choices,
}: {
  slug: string
  defaults: HouseholdDefaults
  choices: DefaultsChoices
}) {
  const year = { type: 'number', min: 1870, max: 2100 } as const
  return (
    <PostForm
      action={householdDefaultsPath(slug)}
      label={copy.edit}
      className="flex flex-col gap-xl"
    >
      {(busy) => (
        <>
          <MoodGroup
            name="climas"
            label={copy.moods}
            moods={choices.moods}
            chosen={defaults.moods}
          />
          <MoodGroup
            name="sem-climas"
            label={copy.noMoods}
            moods={choices.noMoods}
            chosen={defaults.noMoods}
          />
          <PanelGroup sliders={choices.sliders} panel={defaults.panel} />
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
          <button
            type="submit"
            disabled={busy}
            className={buttonVariants({
              variant: 'commit',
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
  saved = false,
  refusal,
}: {
  slug: string
  defaults: HouseholdDefaults
  choices: DefaultsChoices | null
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
          <DefaultsForm slug={slug} defaults={defaults} choices={choices} />
        </FoldRow>
      )}
    </section>
  )
}
