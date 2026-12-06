// A Pessoa by her `email:` or her slug: the MCP's Donos (`owners.ts`) and
// the Trakt connection of a Pessoa (#269). The engine finds her (#464), reading the
// Pessoas through its `DataStore` on every call, so the app never reads
// filmes-dados itself. `owners.ts` narrows it to the Donos.

import {
  normalizeEmail,
  ownerByEmail,
  personByEmail,
  personByLoginSlug,
  type Engine,
  type PersonLogin,
} from '@filmes/engine'

export { normalizeEmail }

/** A Pessoa found by her email. Server only: the email never goes to the
 * browser. */
export type PersonIdentity = PersonLogin

/** Who may log in, as the engine answers: null when no Pessoa (or two)
 * has the e-mail, and when the engine cannot answer (that goes to the
 * log: no one gets in). */
export interface PeopleDirectory {
  byEmail(email: string, ownersOnly?: boolean): Promise<PersonIdentity | null>
  /** The Pessoa of this slug, only while her email is hers alone. */
  bySlug(slug: string): Promise<PersonIdentity | null>
}

export function peopleDirectory(engine: Engine): PeopleDirectory {
  const ask = async (
    effect: ReturnType<typeof ownerByEmail>,
  ): Promise<PersonIdentity | null> => {
    const outcome = await engine.run(effect)
    if (outcome.exitCode === 0) return outcome.output
    const { code, message } = outcome.output.error
    console.error(`engine: login: ${code}: ${message}`)
    return null
  }
  return {
    byEmail: (email, ownersOnly = false) =>
      ask(ownersOnly ? ownerByEmail(email) : personByEmail(email)),
    bySlug: (slug) => ask(personByLoginSlug(slug)),
  }
}
