// The Escala da Pessoa [rating scale] the ruler reads her Notas on (#172):
// her own Notas (Tipo nota, the current one of each film), or the MovieLens
// population's below `[rating_percentile] min_ratings`. A pairwise answer's
// Nota is not hers to count: it only says which of two films she liked more.

import { Effect } from 'effect'
import { ratingScale, type RatingScale } from '../evidence/ruler.ts'
import type { DataStore } from '../data/DataStore.ts'
import { Environment } from '../runtime/Environment.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import type { Weights } from '../runtime/Weights.ts'
import {
  Sqlite,
  type Connection,
  type Row,
  type SqliteError,
} from '../sqlite/Sqlite.ts'
import { num, text } from '../sqlite/row.ts'
import { resolvePerson } from './people.ts'

const OWN_BY_PERSON = `
SELECT pessoa, count(*) AS n FROM notas_vigentes
WHERE tipo = 'nota' AND NOT par_a_par GROUP BY pessoa
`

/** Every Pessoa's count of Notas on her scale, by slug; one absent has
 * none. */
export const ownRatingCounts = (
  db: Connection,
): Effect.Effect<Map<string, number>, SqliteError> =>
  Effect.map(
    db.all(OWN_BY_PERSON),
    (rows) => new Map(rows.map((r) => [text(r, 'pessoa'), num(r, 'n')])),
  )

const OWN = `
SELECT nota, count(*) AS quantidade FROM notas_vigentes
WHERE pessoa = ? AND tipo = 'nota' AND NOT par_a_par GROUP BY nota
`

const counts = (rows: ReadonlyArray<Row>): Map<number, number> =>
  new Map(rows.map((row) => [num(row, 'nota'), num(row, 'quantidade')]))

const ownCounts = (db: Connection, person: string) =>
  Effect.map(db.all(OWN, person), counts)

/** How many Notas of her own `person` has on her scale. */
export const ownRatingCount = (
  db: Connection,
  person: string,
): Effect.Effect<number, SqliteError> =>
  Effect.map(ownCounts(db, person), (own) => {
    let n = 0
    for (const count of own.values()) n += count
    return n
  })

/** Whether `person` has fewer Notas of her own than `[rating_percentile]
 * min_ratings`: a guest or someone new, read on the population. */
export const hasFewRatings = (
  db: Connection,
  person: string,
  weights: Pick<Weights, 'rating_percentile'>,
): Effect.Effect<boolean, SqliteError> =>
  Effect.map(
    ownRatingCount(db, person),
    (n) => n < weights.rating_percentile.min_ratings,
  )

/** The scale of `person` in `db`, with the cuts of `weights`. */
export const readRatingScale = (
  db: Connection,
  person: string,
  weights: Pick<Weights, 'rating_percentile'>,
): Effect.Effect<RatingScale, SqliteError> =>
  Effect.gen(function* () {
    const own = yield* ownCounts(db, person)
    const population = counts(
      yield* db.all('SELECT nota, quantidade FROM notas_movielens'),
    )
    return ratingScale(own, population, weights.rating_percentile)
  })

export interface FewRatingsRequest {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
}

/** Whether the Pessoa has fewer Notas of her own than `[rating_percentile]
 * min_ratings` (`hasFewRatings`): the home leaves her Prateleiras out. */
export const fewRatings = (
  request: FewRatingsRequest,
): Effect.Effect<
  boolean,
  EngineError | SqliteError,
  Environment | Sqlite | DataStore
> =>
  Effect.gen(function* () {
    const { slug } = yield* resolvePerson(request.person)
    const { weights } = yield* Environment
    return yield* (yield* Sqlite).read((db) => hasFewRatings(db, slug, weights))
  })
