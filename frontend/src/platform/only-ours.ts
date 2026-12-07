// Só o que temos on the forms (#500): the services a Session asks for, as
// Nova Sessão, the edit form and the Casa's Padrões show them, named from
// TMDB's list of Brazil (#494). Server only.

import { serviceWithId, type StreamingService } from '@filmes/engine'

/** A streaming service as Só o que temos shows it (#500); `name` and
 * `logo` are null for one TMDB's list does not give now. `aliases` are
 * TMDB's other ids of the same service (#938). */
export type ServiceChoice = {
  id: number
  name: string | null
  logo: string | null
  aliases?: readonly number[]
}

/** What Só o que temos offers on a form (#500): the Casa's services, when
 * the Session is from a Casa that has some, or the services to pick from
 * for this Session only (`offered`, null when TMDB did not answer). */
export type OnlyOursChoice = {
  household: { name: string; services: ServiceChoice[] } | null
  offered: readonly ServiceChoice[] | null
}

/** The services of `ids`, named from TMDB's `offered` list; an id TMDB
 * now lists under another of the same service keeps its own (#938). */
export const serviceChoices = (
  ids: readonly number[],
  offered: readonly StreamingService[] | null,
): ServiceChoice[] =>
  ids.map((id) => {
    const service = offered === null ? undefined : serviceWithId(offered, id)
    return service === undefined
      ? { id, name: null, logo: null }
      : { id, name: service.name, logo: service.logo }
  })
