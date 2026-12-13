// The predicted rating's error (#171): the mean absolute error between the
// Nota prevista [predicted rating] and the held-out Nota, both from 1 to 10.
//
// The taste neighbours (#174) give the prediction; the ranking carries it
// in each film's `predictedRating`. A held-out film no neighbour predicts
// stays out of the error; with none, the report says it is absent. The
// error is measured on the calibrated prediction (#210), the one the
// Cartaz shows, and on the raw one, to see whether the calibration helps.
//
// The confidence (#1702) is measured against what it promises: the mean
// confidence beside the share of films whose Nota landed within its margin
// of the prediction. The safe score against the prediction itself: the
// share of each Pessoa's pairs of held-out films with different Notas that
// each puts in the Notas' order, to see whether `z` helps.

import {
  predictionConfidence,
  type ConfidenceWeights,
} from '../recommendation/prediction-confidence.ts'
import type { RecommendedFilm } from '../recommendation/recommend.ts'

export interface PredictedRatingError {
  /** Held-out films with both a predicted rating and a Nota. */
  readonly films: number
  /** On the calibrated prediction. */
  readonly meanAbsoluteError: number | null
  /** On the prediction before the calibration. */
  readonly rawMeanAbsoluteError: number | null
  /** How the confidence and the safe score did (#1702); absent with no
   * held-out film predicted. */
  readonly confidence?: ConfidenceMeasure
}

export interface ConfidenceMeasure {
  /** The mean confidence, 0 to 1. */
  readonly mean: number
  /** The share of films whose Nota landed within the confidence's margin
   * of the prediction: what the mean confidence promises. */
  readonly withinMargin: number
  /** The share of each Pessoa's pairs with different Notas in their order
   * (a tie, half): by the prediction, and by the safe score; null with no
   * such pair. */
  readonly pairsInOrder: {
    readonly predicted: number | null
    readonly safe: number | null
  }
}

/** A held-out film's predictions, calibrated and raw, its confidence and
 * safe score, and its Nota, all from 1 to 10. */
export interface PredictedPair {
  readonly person: string
  readonly predicted: number
  readonly raw: number
  readonly confidence: number
  readonly safe: number
  readonly rating: number
}

/** `film`'s predicted rating for `person`, calibrated and raw, from 1 to
 * 10, with its confidence and safe score, or `null` when her taste
 * neighbours predict none. */
export const predictedRating = (
  film: RecommendedFilm,
  person: string,
  weights: ConfidenceWeights,
): Omit<PredictedPair, 'person' | 'rating'> | null => {
  const prediction = film.predictedRating?.[person]
  return prediction === undefined
    ? null
    : {
        predicted: prediction.value,
        raw: prediction.raw,
        ...predictionConfidence(prediction, weights),
      }
}

/** A Nota (0,5 to 5) on the predicted rating's scale, the 1 to 10 of the
 * Cartaz's Já vi. */
export const onTenScale = (rating: number): number => 2 * rating

const meanError = (
  pairs: ReadonlyArray<PredictedPair>,
  of: (pair: PredictedPair) => number,
): number | null =>
  pairs.length
    ? pairs.reduce((sum, pair) => sum + Math.abs(of(pair) - pair.rating), 0) /
      pairs.length
    : null

/** The share of pairs of one Pessoa's films with different Notas that
 * `key` puts in the Notas' order, a tie counting half; null with none. */
const inOrder = (
  pairs: ReadonlyArray<PredictedPair>,
  key: (pair: PredictedPair) => number,
): number | null => {
  let compared = 0
  let agreed = 0
  for (const [i, a] of pairs.entries())
    for (const b of pairs.slice(i + 1)) {
      if (a.person !== b.person || a.rating === b.rating) continue
      compared += 1
      const order = (key(a) - key(b)) * (a.rating - b.rating)
      agreed += order > 0 ? 1 : order === 0 ? 0.5 : 0
    }
  return compared ? agreed / compared : null
}

const share = (
  pairs: ReadonlyArray<PredictedPair>,
  of: (pair: PredictedPair) => number,
): number => pairs.reduce((sum, pair) => sum + of(pair), 0) / pairs.length

/** The error over the held-out films, calibrated and raw, and how the
 * confidence and the safe score did. */
export const predictedRatingError = (
  pairs: ReadonlyArray<PredictedPair>,
  weights: ConfidenceWeights,
): PredictedRatingError => ({
  films: pairs.length,
  meanAbsoluteError: meanError(pairs, (pair) => pair.predicted),
  rawMeanAbsoluteError: meanError(pairs, (pair) => pair.raw),
  ...(pairs.length > 0 && {
    confidence: {
      mean: share(pairs, (pair) => pair.confidence),
      withinMargin: share(pairs, (pair) =>
        Math.abs(pair.predicted - pair.rating) <= weights.margin ? 1 : 0,
      ),
      pairsInOrder: {
        predicted: inOrder(pairs, (pair) => pair.predicted),
        safe: inOrder(pairs, (pair) => pair.safe),
      },
    },
  }),
})
