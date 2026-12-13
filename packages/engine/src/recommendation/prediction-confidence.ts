// The confidence of the Nota prevista and its safe score (#1702).
//
// The taste neighbours who rated a film give its Nota prevista, the mean of
// their readings on her scale; how many they are (`raters`) and how much
// they agree (`deviation`, the standard deviation of those readings) say
// how sure it is. A few neighbours who happen to agree say less than many,
// so the deviation is pulled toward `prior_deviation`, as if `prior_raters`
// more neighbours had spread that much:
//
//   s² = (raters × deviation² + prior_raters × prior_deviation²)
//        / (raters + prior_raters)
//   standard error = s / √raters
//
// The confidence is the chance, under a normal error of that size, that
// her Nota lands within `margin` points of the prediction:
// erf(margin / (standard error × √2)). The safe score is the prediction
// minus `z` standard errors: "10 com 60% de confiança é pior que 8 com
// 100%" (the Dono, 2026-12-13). Explorar's Nota prevista order, the
// Lançamentos' and the Aposta shelf go by it; the Recomendação does not,
// since the neighbours' Evidence already reads raters and agreement.
//
// Both read the deviation rounded to 2 places, as the Session keeps it, so
// a Cartaz read from a version says what the Recomendação said.

import { pyRound } from '../compat/index.ts'
import type { Weights } from '../runtime/Weights.ts'

export type ConfidenceWeights = Weights['prediction_confidence']

/** What the confidence reads of a Nota prevista. */
export interface PredictionSpread {
  /** 1 to 10. */
  readonly value: number
  /** How many taste neighbours rated the film. */
  readonly raters: number
  /** The standard deviation of their readings on her scale, 1 to 10. */
  readonly deviation: number
}

export interface PredictionConfidence {
  /** The chance her Nota lands within `margin` of the prediction, 0 to 1,
   * rounded to 2 places. */
  readonly confidence: number
  /** The prediction minus `z` standard errors, rounded to 2 places. */
  readonly safe: number
}

/** The error function, Abramowitz and Stegun 7.1.26 (error below 1,5 ×
 * 10⁻⁷). */
const erf = (x: number): number => {
  const sign = x < 0 ? -1 : 1
  const a = Math.abs(x)
  const t = 1 / (1 + 0.3275911 * a)
  const poly =
    t *
    (0.254829592 +
      t *
        (-0.284496736 +
          t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))))
  return sign * (1 - poly * Math.exp(-a * a))
}

const standardError = (
  { raters, deviation }: PredictionSpread,
  weights: ConfidenceWeights,
): number => {
  const { prior_raters, prior_deviation } = weights
  const d = pyRound(deviation, 2)
  const variance =
    (raters * d * d + prior_raters * prior_deviation * prior_deviation) /
    (raters + prior_raters)
  return Math.sqrt(variance / raters)
}

/** How sure a Nota prevista is, and its safe score. */
export const predictionConfidence = (
  prediction: PredictionSpread,
  weights: ConfidenceWeights,
): PredictionConfidence => {
  const error = standardError(prediction, weights)
  return {
    confidence: pyRound(
      error === 0 ? 1 : erf(weights.margin / (error * Math.SQRT2)),
      2,
    ),
    safe: pyRound(prediction.value - weights.z * error, 2),
  }
}
