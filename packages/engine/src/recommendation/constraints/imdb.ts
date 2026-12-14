import { Effect } from 'effect'
import { ratingText, integerText } from '../../evidence/wording.ts'
import { engineError } from '../../runtime/EngineError.ts'
import { pass, type Constraint, type ConstraintModule } from '../constraints.ts'

// Nota mínima [min_rating] (#648): "só coisa nota 8". Above the Catálogo's
// fixed floor (`[catalog] min_imdb_rating`), the film whose IMDb rating is
// below the one asked leaves, and so does a film with no rating: nobody can
// say it is above. At the floor or below it removes nothing, since every
// Candidate already passed it. It never relaxes when the list falls short.

export interface MinRatingRequest {
  /** The lowest IMDb rating, from 7 to 9,5 in steps of 0,5. */
  readonly minRating?: number
}

const MIN_RATING_LOWEST = 7
const MIN_RATING_HIGHEST = 9.5
const MIN_RATING_STEP = 0.5

/** Whether `rating` is one the Restrição takes. */
export const validMinRating = (rating: number): boolean =>
  rating >= MIN_RATING_LOWEST &&
  rating <= MIN_RATING_HIGHEST &&
  Number.isInteger(rating / MIN_RATING_STEP)

/** "nota 8+ no IMDb". */
export const minRatingLabel = (rating: number): string =>
  `nota ${ratingText(rating)}+ no IMDb`

const minRating = (rating: number): Constraint => ({
  name: 'min_rating',
  toJson: () => ({ rating }),
  stored: () => ({ name: 'min_rating', rating }),
  result: () => ({}),
  evaluate: (context, films) =>
    Effect.succeed(
      new Map(
        [...films.values()]
          .filter(
            (film) =>
              rating <= context.weights.catalog.min_imdb_rating ||
              (film.imdbRating !== null && film.imdbRating >= rating),
          )
          .map((film) => [film.id, pass()]),
      ),
    ),
})

export const minRatingModule: ConstraintModule<MinRatingRequest> = {
  name: 'min_rating',
  read: ({ minRating: rating }) =>
    Effect.gen(function* () {
      if (rating === undefined) return undefined
      if (!validMinRating(rating))
        return yield* engineError(
          'invalid_usage',
          `a nota mínima vai de 7 a 9,5, de meio em meio ponto (veio ${ratingText(rating)})`,
        )
      return minRating(rating)
    }),
  label: (stored) => minRatingLabel(Number(stored['rating'])),
}

// Votos mínimos [min_votes] (#648): "nada obscuro demais". Above the
// Catálogo's fixed floor (`[catalog] min_votes`), the film with fewer IMDb
// votes than asked leaves; at the floor or below it removes nothing. It
// never relaxes when the list falls short.

export interface MinVotesRequest {
  /** The fewest IMDb votes, from 1.000 to 1.000.000. */
  readonly minVotes?: number
}

const MIN_VOTES_LOWEST = 1000
const MIN_VOTES_HIGHEST = 1_000_000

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
