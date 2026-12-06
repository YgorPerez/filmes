// Só das listas [watchlist_only]: "das nossas listas", "da watchlist"
// (#504). Only the film on some Presente's current Watchlist stays: the
// list of her latest import that has one, less the films she has seen, as
// the Watchlist signal reads it. A film she saw stays while it is on
// another Presente's list. In a Session of a Casa, a film on the Lista da
// Casa (#502) stays too. The card already says whose list it is on (the
// Watchlist Evidence), so the Restrição adds no line. Stored in the
// version and brought back by a redo; it never relaxes.

import { Effect } from 'effect'
import { text } from '../../sqlite/row.ts'
import { pass, type Constraint, type ConstraintModule } from '../constraints.ts'
import { WANTED } from '../signals/watchlist.ts'

export interface WatchlistOnlyRequest {
  /** Only films on some Presente's watchlist. */
  readonly watchlistOnly?: boolean
}

const watchlistOnly: Constraint = {
  name: 'watchlist_only',
  toJson: () => ({}),
  stored: () => ({ name: 'watchlist_only' }),
  result: () => ({}),
  evaluate: (context, films) =>
    Effect.gen(function* () {
      const rows = yield* context.db.all(
        `SELECT DISTINCT w.filme_id ${WANTED} AND w.pessoa IN (${context.attendees.map(() => '?').join(', ')})`,
        ...context.attendees,
      )
      const wanted = new Set([
        ...rows.map((row) => text(row, 'filme_id')),
        ...(context.householdFilms ?? []),
      ])
      return new Map(
        [...films.keys()]
          .filter((id) => wanted.has(id))
          .map((id) => [id, pass()]),
      )
    }),
}

export const watchlistOnlyModule: ConstraintModule<WatchlistOnlyRequest> = {
  name: 'watchlist_only',
  read: (request) =>
    Effect.succeed(request.watchlistOnly ? watchlistOnly : undefined),
  label: () => 'só das listas',
}
