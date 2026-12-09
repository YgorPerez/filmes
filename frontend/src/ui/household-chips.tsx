import { useId } from 'react'
import type { PanelSlider } from '@filmes/engine'
import type { SessionHouseholdChoice } from '#/platform/sessions'
import { HOUSEHOLD_DEFAULTS } from './household-defaults.copy'
import { Submit } from './person-parts'
import { presetSummary } from './preset-summary'

// The Casas on Nova Sessão (#489), at the top of "Quem vai assistir?"
// (#1156): each pill posts the form with `usar-casa=<slug>`, and it comes
// back with the Casa's members as the chips, its Padrões marked on top of
// what the Dono had set, and the Casa kept in `casa` for the Session to
// record. With one chosen, "Sem Casa" takes it away. None when the Dono is
// in no Casa.

const copy = HOUSEHOLD_DEFAULTS.chips

export function HouseholdChips({
  households,
  chosen,
  busy,
  sliders = [],
}: {
  households: readonly SessionHouseholdChoice[]
  /** The Painel's sliders, to name the Casa's steps (#505). */
  sliders?: readonly PanelSlider[]
  /** The Casa the form was filled from, by slug. */
  chosen?: string
  busy: boolean
}) {
  const id = useId()
  if (households.length === 0) return null
  const current = households.find((h) => h.household === chosen)
  const said = current ? presetSummary(current.defaults, sliders) : ''
  return (
    <div role="group" aria-labelledby={id} className="flex flex-col gap-sm">
      <span id={id} className="font-display text-field-label">
        {copy.title}
      </span>
      {current && <input type="hidden" name="casa" value={current.household} />}
      <div className="flex flex-wrap gap-sm">
        {households.map((h) => (
          <Submit
            key={h.household}
            name="usar-casa"
            value={h.household}
            disabled={busy}
            aria-pressed={h.household === current?.household}
          >
            {h.name}
          </Submit>
        ))}
        {current && (
          <Submit name="usar-casa" value="" disabled={busy}>
            {copy.clear}
          </Submit>
        )}
      </div>
      {/* Chosen, the pressed pill says so; the line is only for what the
          Casa's Padrões mark (#1166). */}
      {(!current || said !== '') && (
        <p className="text-meta text-ink-2">
          {current ? `${copy.chosen(current.name)} · ${said}` : copy.lead}
        </p>
      )}
    </div>
  )
}
