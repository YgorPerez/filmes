// What the Link da Sessão's film sheet toggles of the Lista da Casa
// (#502): the Session's Casa and its films, when the Presente is in it.
// Apart from `household-list.ts`, whose posts reach the login, so the
// Session link reads it without importing them. Server only.

import { readHousehold, readHouseholdList, type Engine } from '@filmes/engine'
import { logEngineError } from './engine'

/** A Casa's list as a Cartaz card or the film sheet toggles it: the Casa
 * and the films on it. */
export type WantedList = {
  household: string
  name: string
  films: readonly string[]
}

/** The list a Presente toggles on the Link da Sessão: the Session's Casa's
 * (`household`), when she is in it, read as the Session's Dono (`owner`),
 * who signs her posts. Absent otherwise, or when the engine cannot run. */
export async function linkWanted(
  engine: Engine,
  household: string | null,
  owner: string | null,
  person: string,
): Promise<{ wanted?: { list: WantedList; signer: string } }> {
  if (household === null || owner === null) return {}
  const casa = await engine.run(readHousehold({ household }), { owner })
  if (casa.exitCode !== 0 || !casa.output.members.includes(person)) return {}
  const list = await engine.run(readHouseholdList({ household }), { owner })
  if (list.exitCode !== 0) {
    logEngineError(list)
    return {}
  }
  return {
    wanted: {
      list: {
        household,
        name: casa.output.name,
        films: list.output.films.map((f) => f.film),
      },
      signer: owner,
    },
  }
}
