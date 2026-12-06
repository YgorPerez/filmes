// The head of the Galeria's rating mode (#569, map #452): whose taste she
// rates and how many Notas that Pessoa has against `[rating_percentile]
// min_ratings`, from which the ruler reads her on her own scale. The count
// is the scale's: her Notas in force, no pairwise answer.

import { Effect } from 'effect'
import type { DataStore } from '../data/DataStore.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import { Environment } from '../runtime/Environment.ts'
import { Sqlite, type SqliteError } from '../sqlite/Sqlite.ts'
import { resolvePerson } from './people.ts'
import { ownRatingCount } from './rating-scale.ts'

export interface RatingProgressRequest {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
}

export interface RatingProgress {
  readonly person: string
  readonly name: string
  /** She is a Dono: she rates for herself, no one else for her. */
  readonly owner: boolean
  /** Her Notas on her scale. */
  readonly rated: number
  /** `[rating_percentile] min_ratings`. */
  readonly needed: number
}

/** The Pessoa and her Notas against the ruler's minimum. Fails
 * `unknown_person` on a name of no one. */
export const ratingProgress = (
  request: RatingProgressRequest,
): Effect.Effect<
  RatingProgress,
  EngineError | SqliteError,
  Sqlite | Environment | DataStore
> =>
  Effect.gen(function* () {
    const person = yield* resolvePerson(request.person)
    const { weights } = yield* Environment
    const rated = yield* (yield* Sqlite).read((db) =>
      ownRatingCount(db, person.slug),
    )
    return {
      person: person.slug,
      name: person.name,
      owner: person.owner,
      rated,
      needed: weights.rating_percentile.min_ratings,
    }
  })
