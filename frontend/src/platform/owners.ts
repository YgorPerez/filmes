// Who may log in: a Pessoa with `owner: true` and an `email:` (map #72), as
// the engine finds her (`people-directory.ts`, #464).

import type { Engine } from '@filmes/engine'
import { peopleDirectory, type PersonIdentity } from './people-directory'

/** The Dono of the request: whoever is logged in. Server only: the email
 * never goes to the browser. */
export type Owner = PersonIdentity

export interface OwnerDirectory {
  /** The Dono whose `email:` is this one, or null: no Pessoa has it, the
   * Pessoa who has it is not Dono, or two Donos have it. */
  ownerByEmail(email: string): Promise<Owner | null>
}

export function ownersFromEngine(engine: Engine): OwnerDirectory {
  const people = peopleDirectory(engine)
  return { ownerByEmail: (email) => people.byEmail(email, true) }
}
