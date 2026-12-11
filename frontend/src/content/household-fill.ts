import type { HouseholdJson } from '@filmes/engine'
import { mergeReadFields } from '@filmes/engine/merge-fields'
import type { SessionRequestForm } from './session-request'

// What a Casa's chip does to Nova Sessão (#489): its members as the
// Presentes, its Padrões on top of what the Dono had set (as a Programa),
// the Casa kept. The server's `usar-casa` (with no JavaScript) and the
// browser's tap (#1578) fill the form by this same rule.

/** A Casa as the chip knows it. */
type HouseholdFill = {
  household: string
  members: readonly string[]
  defaults: HouseholdJson['defaults']
}

/** `draft` with the Casa's members as the Presentes, its defaults on top
 * and the Casa kept. */
export const fillFromHousehold = (
  draft: Partial<SessionRequestForm>,
  household: HouseholdFill,
): Partial<SessionRequestForm> => ({
  ...mergeReadFields(
    { ...draft, attendees: [...household.members] },
    household.defaults,
  ),
  household: household.household,
})
