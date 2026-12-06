// Só o que temos on the forms (#500): the services a Session asks for, as
// Nova Sessão, the edit form and the Casa's Padrões show them, named from
// TMDB's list of Brazil (#494). Server only.

import type { StreamingService } from '@filmes/engine'

/** A streaming service as Só o que temos shows it (#500); `name` and
 * `logo` are null for one TMDB's list does not give now. */
export type ServiceChoice = {
  id: number
  name: string | null
  logo: string | null
}

/** What Só o que temos offers on a form (#500): the Casa's services, when
 * the Session is from a Casa that has some, or the services to pick from
 * for this Session only (`offered`, null when TMDB did not answer). */
export type OnlyOursChoice = {
  household: { name: string; services: ServiceChoice[] } | null
  offered: readonly ServiceChoice[] | null
}

/** The services of `ids`, named from TMDB's `offered` list. */
export const serviceChoices = (
  ids: readonly number[],
  offered: readonly StreamingService[] | null,
): ServiceChoice[] =>
  ids.map(
    (id) => offered?.find((s) => s.id === id) ?? { id, name: null, logo: null },
  )
