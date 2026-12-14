import { controlValues } from '#/content/form-fields'
import { useId } from 'react'
import type { PanelSlider } from '@filmes/engine'
import type { SessionHouseholdChoice } from '#/platform/sessions'
import { HOUSEHOLD_DEFAULTS } from './household-defaults.copy'
import { CHOICE_PILL } from './ds/choice-pill'
import { MarkText } from './ds/option'
import { InlineIcon as Icon } from './ds/icons'
import { presetSummary } from './preset-summary'

// The Casas on Nova Sessão (#489), at the top of "Quem vai assistir?"
// (#1156): each pill (the pill of a Programa or a Clima, #1556) posts the
// form with `usar-casa=<slug>`, and it comes back with the Casa's members as the chips, its Padrões marked on top of
// what the Dono had set, and the Casa kept in `casa` for the Session to
// record. With one chosen, "Sem Casa" takes it away. None when the Dono is
// in no Casa.

const copy = HOUSEHOLD_DEFAULTS.chips

/** One Casa's pill: pressed, it is the Casa the form was filled from. */
function HouseholdPill({
  household,
  pressed,
  busy,
}: {
  household: SessionHouseholdChoice
  pressed: boolean
  busy: boolean
}) {
  return (
    <button
      type="submit"
      name="usar-casa"
      value={household.household}
      disabled={busy}
      aria-pressed={pressed}
      className={CHOICE_PILL}
    >
      {pressed && <Icon name="check" className="size-4 shrink-0" />}
      <MarkText>{household.name}</MarkText>
    </button>
  )
}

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
    <div
      ref={controlValues({ casa: current?.household })}
      role="group"
      aria-labelledby={id}
      className="flex flex-col gap-sm"
    >
      <span id={id} className="font-display text-field-label">
        {copy.title}
      </span>
      <div className="flex flex-wrap gap-sm">
        {households.map((h) => (
          <HouseholdPill
            key={h.household}
            household={h}
            pressed={h.household === current?.household}
            busy={busy}
          />
        ))}
        {current && (
          <button
            type="submit"
            name="usar-casa"
            value=""
            disabled={busy}
            className={CHOICE_PILL}
          >
            <MarkText>{copy.clear}</MarkText>
          </button>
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
