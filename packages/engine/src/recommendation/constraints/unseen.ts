// Só filmes que ninguém viu [unseen]: the film some Presente has seen is
// out (`restricoes/sem_ja_visto.py`). On by default in every Sessão and
// Prateleira (#996): a Sessão's request without `unseen` gets it, and only
// `unseen: false` turns it off, and then a seen film competes with no
// penalty, since a Já visto weighs nothing (#996). A film the Presente would
// rewatch stays (#401).
//
// The default is not stored, as the Série na ordem's (#165): a version
// stores `{name: unseen, off: true}` when it is off, and a refazer keeps
// that. A Session stored before #996 with `{name: unseen}` reads as on.
// Outside a Session (`recommend` alone, the `evaluate`) nothing turns it on.

import { Effect } from 'effect'
import { SEEN_AGAINST } from '../../people/rewatch.ts'
import { text } from '../../sqlite/row.ts'
import {
  pass,
  type Constraint,
  type ConstraintModule,
  type StoredConstraint,
} from '../constraints.ts'

export interface UnseenRequest {
  /** "Só filmes que ninguém viu": `false` turns the Sessão's default off. */
  readonly unseen?: boolean
}

/** Whether a stored `unseen` is the one turned off. */
export const unseenOff = (stored: StoredConstraint | undefined): boolean =>
  (stored as (StoredConstraint & { off?: unknown }) | undefined)?.off === true

const on: Constraint = {
  name: 'unseen',
  toJson: () => ({}),
  stored: () => ({ name: 'unseen' }),
  unstored: true,
  result: () => ({}),
  evaluate: (context, films) =>
    Effect.gen(function* () {
      const rows = yield* context.db.all(
        `SELECT filme_id FROM ${SEEN_AGAINST} WHERE pessoa IN (${context.attendees.map(() => '?').join(', ')}) ORDER BY filme_id`,
        ...context.attendees,
      )
      const seen = new Set(rows.map((row) => text(row, 'filme_id')))
      return new Map(
        [...films.keys()]
          .filter((id) => !seen.has(id))
          .map((id) => [id, pass()]),
      )
    }),
}

/** Turned off: every film passes, and the version stores that it is off. */
const off: Constraint = {
  name: 'unseen',
  toJson: () => ({ off: true }),
  stored: () => ({ name: 'unseen', off: true }),
  result: () => ({}),
  evaluate: (_context, films) =>
    Effect.succeed(new Map([...films.keys()].map((id) => [id, pass()]))),
}

export const unseenModule: ConstraintModule<UnseenRequest> = {
  name: 'unseen',
  read: (request) =>
    Effect.succeed(
      request.unseen === true ? on : request.unseen === false ? off : undefined,
    ),
  label: (stored) => (unseenOff(stored) ? 'já vistos também' : 'nada repetido'),
  inherit: (request, stored) =>
    request.unseen !== undefined
      ? request
      : { ...request, unseen: !unseenOff(stored) },
}
