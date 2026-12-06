// Votos mínimos [min_votes] (#648): "nada obscuro demais". Above the
// Catálogo's fixed floor (`[catalog] min_votes`), the film with fewer IMDb
// votes than asked leaves; at the floor or below it removes nothing. It
// never relaxes when the list falls short.

import { Effect } from 'effect'
import { integerText } from '../../evidence/wording.ts'
import { engineError } from '../../runtime/EngineError.ts'
import { pass, type Constraint, type ConstraintModule } from '../constraints.ts'

export interface MinVotesRequest {
  /** The fewest IMDb votes, from 1.000 to 1.000.000. */
  readonly minVotes?: number
}

export const MIN_VOTES_LOWEST = 1000
export const MIN_VOTES_HIGHEST = 1_000_000

const minVotes = (votes: number): Constraint => ({
  name: 'min_votes',
  toJson: () => ({ votes }),
  stored: () => ({ name: 'min_votes', votes }),
  result: () => ({}),
  evaluate: (_, films) =>
    Effect.succeed(
      new Map(
        [...films.values()]
          .filter((film) => film.votes >= votes)
          .map((film) => [film.id, pass()]),
      ),
    ),
})

export const minVotesModule: ConstraintModule<MinVotesRequest> = {
  name: 'min_votes',
  read: ({ minVotes: votes }) =>
    Effect.gen(function* () {
      if (votes === undefined) return undefined
      if (
        !Number.isInteger(votes) ||
        votes < MIN_VOTES_LOWEST ||
        votes > MIN_VOTES_HIGHEST
      )
        return yield* engineError(
          'invalid_usage',
          `os votos mínimos vão de 1.000 a 1.000.000 (veio ${integerText(votes)})`,
        )
      return minVotes(votes)
    }),
  label: (stored) => `${integerText(Number(stored['votes']))}+ votos no IMDb`,
}
