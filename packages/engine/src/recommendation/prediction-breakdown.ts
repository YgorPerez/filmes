// How a Nota prevista came about (#651, map #461): how many of her taste
// neighbours rated the film, where each one's rating sits on her scale
// (lowest, median, highest), the films each shares with her (median), and
// the number before and after the Calibração, and how sure it is (#1702).
// It reads the round of the
// Recomendação (`roundRaters`, `predict`), so its `value` is the
// `predictedRating` the Cartaz shows. The neighbours are MovieLens users,
// anonymous: no id leaves. Computed on request, nothing stored.

import { resolvePanel } from './panel.ts'
import { Effect } from 'effect'
import { pyRound } from '../compat/index.ts'
import { resolvePerson } from '../people/people.ts'
import { readRatingScale } from '../people/rating-scale.ts'
import type { EngineServices } from '../runtime/Engine.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { Environment } from '../runtime/Environment.ts'
import { Run } from '../runtime/Run.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'
import { catalogFilm, type Candidate } from './candidates.ts'
import type { Round } from './signals/Signal.ts'
import {
  predictionConfidence,
  type ConfidenceWeights,
} from './prediction-confidence.ts'
import {
  onHerScale,
  predict,
  roundRaters,
  type Rater,
  type RoundRaters,
} from './taste-neighbors.ts'

export interface PredictionBreakdownRequest {
  /** Slug, name or alias of the Pessoa. */
  readonly person: string
  /** The film's Catálogo id (tt...). */
  readonly film: string
}

/** Lowest, median and highest, 1 to 10, rounded to 2 places. */
export interface PredictionSpread {
  readonly min: number
  readonly median: number
  readonly max: number
}

export interface ExplainedPrediction {
  /** Each rater's rating read on her scale, before the Calibração. */
  readonly spread: PredictionSpread
  /** The median number of films each rater shares with her. */
  readonly sharedFilms: number
  /** Before the Calibração, 1 to 10, rounded to 2 places. */
  readonly raw: number
  /** The Nota prevista, as `predictedRating` gives it. */
  readonly value: number
  readonly calibration: {
    /** How many of her films it was fitted on; 0, none. */
    readonly films: number
    /** `value − raw`: below 0 her neighbours rate higher than her. */
    readonly shift: number
  }
  /** How sure `value` is (#1702), from how many rated the film and how
   * much they agree. */
  readonly confidence: {
    /** The chance her Nota lands within `margin` of `value`, 0 to 1. */
    readonly value: number
    /** The standard deviation of the raters' readings on her scale after
     * the Calibração, 1 to 10, rounded to 2 places: how much they agree. */
    readonly deviation: number
    /** How far her Calibração misses her own Notas, 1 to 10, rounded to 2
     * places (#1723): the error that stays with any number of raters. */
    readonly residual: number
    /** In points of 10, `[prediction_confidence] margin`. */
    readonly margin: number
    /** `value` less its doubt, the order of Explorar's Nota prevista. */
    readonly safe: number
  }
}

export interface PredictionBreakdown {
  /** Her slug. */
  readonly person: string
  readonly film: string
  /** Her taste neighbours, up to `[taste_neighbors] k`. */
  readonly neighbors: number
  /** How many of them rated the film. */
  readonly raters: number
  /** Null when too few rated it, or she has no neighbour. */
  readonly prediction: ExplainedPrediction | null
}

const median = (values: ReadonlyArray<number>): number => {
  const sorted = values.toSorted((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1
    ? sorted[middle]!
    : (sorted[middle - 1]! + sorted[middle]!) / 2
}

const spreadOf = (
  { scale }: RoundRaters,
  raters: ReadonlyArray<Rater>,
): PredictionSpread => {
  const readings = raters.map((r) => onHerScale(scale, r.percentile)!)
  return {
    min: pyRound(Math.min(...readings), 2),
    median: pyRound(median(readings), 2),
    max: pyRound(Math.max(...readings), 2),
  }
}

const explain = (
  round: RoundRaters,
  raters: ReadonlyArray<Rater>,
  weights: ConfidenceWeights,
): ExplainedPrediction | null => {
  const prediction = predict(
    round.scale,
    round.calibration,
    raters,
    round.residual,
  )
  if (prediction === null) return null
  const value = pyRound(prediction.value, 2)
  const raw = pyRound(prediction.raw, 2)
  const deviation = pyRound(prediction.deviation, 2)
  const { confidence, safe } = predictionConfidence(
    {
      value,
      raters: prediction.raters,
      deviation,
      residual: prediction.residual,
    },
    weights,
  )
  return {
    spread: spreadOf(round, raters),
    sharedFilms: median(raters.map((r) => r.shared)),
    raw,
    value,
    calibration: {
      films: round.calibration.films,
      shift: pyRound(value - raw, 2),
    },
    confidence: {
      value: confidence,
      deviation,
      residual: pyRound(prediction.residual, 2),
      margin: weights.margin,
      safe,
    },
  }
}

/** The round the Recomendação would have with her alone and this film. */
const roundOf = (db: Connection, person: string, film: Candidate) =>
  Effect.gen(function* () {
    const { weights } = yield* Environment
    const round: Round = {
      db,
      weights,
      today: (yield* Run).today,
      candidates: new Map([[film.id, film]]),
      attendees: [person],
      moods: [],
      panel: (yield* resolvePanel(undefined)).values,
      tags: [],
      scales: new Map([[person, yield* readRatingScale(db, person, weights)]]),
    }
    return yield* roundRaters(round, person)
  })

/** How `person`'s Nota prevista of `film` came about. Fails
 * `unknown_target` on a film out of the Catálogo. */
export const predictionBreakdown = (
  request: PredictionBreakdownRequest,
): Effect.Effect<
  PredictionBreakdown,
  EngineError | SqliteError,
  EngineServices | Run
> =>
  Effect.gen(function* () {
    const person = (yield* resolvePerson(request.person)).slug
    return yield* (yield* Sqlite).read((db) =>
      Effect.gen(function* () {
        const film = yield* catalogFilm(db, request.film)
        if (film === undefined)
          return yield* engineError(
            'unknown_target',
            `${request.film} não está no Catálogo`,
          )
        const round = yield* roundOf(db, person, film)
        const raters = round.byFilm.get(film.id) ?? []
        const { weights } = yield* Environment
        return {
          person,
          film: film.id,
          neighbors: round.neighbors,
          raters: raters.length,
          prediction: explain(round, raters, weights.prediction_confidence),
        }
      }),
    )
  })
