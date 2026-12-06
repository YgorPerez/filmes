// Exceções [exceptions] of the Session (#537): the films the Dono brought
// back past a tag Restrição. A film here passes every tag Restrição
// (`no_sad`, `no_slow`, `no_mood`, `no_violence`), never a Veto, `unseen`
// or the others. It removes nothing itself; the Session stores it in
// `context.constraints`, and a refazer keeps the films it had and adds the
// ones it asks for. A Mantido every voter said yes to joins them when a
// refazer adds a tag Restrição (`sparedKept`), with a warning when that
// Restrição would have taken it.

import { Effect } from 'effect'
import {
  pass,
  type Constraint,
  type ConstraintModule,
  type StoredConstraint,
} from '../constraints.ts'

export interface ExceptionsRequest {
  /** Film ids that pass every tag Restrição. */
  readonly exceptions?: ReadonlyArray<string>
  /** The Mantidos every voter said yes to, on a refazer that adds a tag
   * Restrição: they join the Exceções, with a warning. */
  readonly sparedKept?: ReadonlyArray<string>
}

const filmsOf = (stored: StoredConstraint | undefined): string[] =>
  Array.isArray(stored?.['films']) ? stored['films'].map(String) : []

const exceptions = (
  films: ReadonlyArray<string>,
  spared: ReadonlyArray<string>,
): Constraint => ({
  name: 'exceptions',
  exempts: new Set(films),
  ...(spared.length > 0 && { spares: new Set(spared) }),
  toJson: () => ({ films: [...films] }),
  stored: () => ({ name: 'exceptions', films: [...films] }),
  result: () => ({}),
  evaluate: (_context, candidates) =>
    Effect.succeed(new Map([...candidates.keys()].map((id) => [id, pass()]))),
})

export const exceptionsModule: ConstraintModule<ExceptionsRequest> = {
  name: 'exceptions',
  read: (request) => {
    const spared = request.sparedKept ?? []
    const films = [...new Set([...(request.exceptions ?? []), ...spared])]
    return Effect.succeed(
      films.length > 0 ? exceptions(films, spared) : undefined,
    )
  },
  label: (stored) => {
    const count = filmsOf(stored).length
    return count === 1
      ? '1 filme trazido de volta'
      : `${count} filmes trazidos de volta`
  },
  inherit: (request, stored) => {
    const films = [
      ...new Set([...filmsOf(stored), ...(request.exceptions ?? [])]),
    ]
    return films.length > 0 ? { ...request, exceptions: films } : request
  },
}
