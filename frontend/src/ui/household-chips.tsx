import type { PanelSlider } from '@filmes/engine'
import type { SessionHouseholdChoice } from '#/platform/sessions'
import { HOUSEHOLD_DEFAULTS } from './household-defaults.copy'
import { Section, Submit } from './person-parts'
import { presetSummary } from './preset-summary'

// The Casas on Nova Sessão (#489): each chip posts the form with
// `usar-casa=<slug>`, and it comes back with the Casa's members as the
// Presentes, its Padrões marked on top of what the Dono had set, and the
// Casa kept in `casa` for the Session to record. With one chosen, "Sem
// Casa" takes it away. None when the Dono is in no Casa.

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
  if (households.length === 0) return null
  const current = households.find((h) => h.household === chosen)
  return (
    <Section
      id="casa"
      title={copy.title}
      lead={current ? copy.chosen(current.name) : copy.lead}
    >
      {current && <input type="hidden" name="casa" value={current.household} />}
      <ul className="flex flex-col gap-sm">
        {households.map((h) => (
          <li
            key={h.household}
            className="flex flex-col gap-xs sm:flex-row sm:items-center sm:gap-md"
          >
            <Submit
              name="usar-casa"
              value={h.household}
              disabled={busy}
              aria-pressed={h.household === current?.household}
              className="shrink-0 self-start sm:self-auto"
            >
              {h.name}
            </Submit>
            <span className="text-meta text-ink-2">
              {[h.memberNames.join(', '), presetSummary(h.defaults, sliders)]
                .filter((part) => part !== '')
                .join(' · ')}
            </span>
          </li>
        ))}
      </ul>
      {current && (
        <Submit name="usar-casa" value="" disabled={busy}>
          {copy.clear}
        </Submit>
      )}
    </Section>
  )
}
