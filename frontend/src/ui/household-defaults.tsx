import { householdDefaultsSubmit } from '#/content/household-mutations'
import type {
  HouseholdDefaults,
  HouseholdDefaultsRefusal,
} from '#/content/household-defaults'
import { householdDefaultsPath } from '#/content/household-defaults'
import type { DefaultsChoices } from '#/platform/household-defaults'
import { HOUSEHOLD_DEFAULTS } from './household-defaults.copy'
import { FoldRow } from './ds/fold-row'
import { Alert, PlainNotice } from './ds/status'
import { PresetFieldsForm } from './preset-fields-form'
import { presetSummary } from './preset-summary'

// A Casa's Padrões (#489), a section of the Casa page: what a Session started
// from the Casa marks, in one line, and the form that changes it, folded
// (`PresetFieldsForm`, the fields of a Programa).

const copy = HOUSEHOLD_DEFAULTS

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
      {saved && <PlainNotice>{copy.saved}</PlainNotice>}
      {refusal && <Alert>{copy.refusals[refusal]}</Alert>}
      <p className="font-medium text-pretty">{summary || copy.none}</p>
      {choices === null ? (
        <Alert>{copy.unavailable}</Alert>
      ) : (
        <FoldRow summary={copy.edit} open={refusal !== undefined}>
          <PresetFieldsForm
            mutation={householdDefaultsSubmit}
            id="padroes"
            action={householdDefaultsPath(slug)}
            label={copy.edit}
            defaults={defaults}
            choices={choices}
            hasServices={hasServices}
            submit={{ idle: copy.submit, busy: copy.submitting }}
          />
        </FoldRow>
      )}
    </section>
  )
}
