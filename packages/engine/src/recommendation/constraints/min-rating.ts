// Nota mínima [min_rating] (#648): "só coisa nota 8". Above the Catálogo's
// fixed floor (`[catalog] min_imdb_rating`), the film whose IMDb rating is
// below the one asked leaves, and so does a film with no rating: nobody can
// say it is above. At the floor or below it removes nothing, since every
// Candidate already passed it. It never relaxes when the list falls short.

import { Effect } from 'effect'
import { ratingText } from '../../evidence/wording.ts'
import { engineError } from '../../runtime/EngineError.ts'
import { pass, type Constraint, type ConstraintModule } from '../constraints.ts'

export interface MinRatingRequest {
  /** The lowest IMDb rating, from 7 to 9,5 in steps of 0,5. */
  readonly minRating?: number
}

export const MIN_RATING_LOWEST = 7
export const MIN_RATING_HIGHEST = 9.5
export const MIN_RATING_STEP = 0.5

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
