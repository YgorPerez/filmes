// The breakdowns of a Nota prevista the stories and tests show (#651), as
// the engine gives them: with the Calibração, without it (few Notas), and
// with no taste neighbour.
import type { PredictionBreakdown } from '@filmes/engine'

export const WITH_CALIBRATION: PredictionBreakdown = {
  person: 'ygor',
  film: 'tt9000601',
  neighbors: 50,
  raters: 12,
  prediction: {
    spread: { min: 6.12, median: 8.04, max: 9.31 },
    sharedFilms: 23,
    raw: 8.13,
    value: 7.47,
    calibration: { films: 41, shift: -0.66 },
    confidence: {
      value: 0.49,
      deviation: 1.12,
      residual: 1.47,
      margin: 1,
      safe: 5.96,
    },
  },
}

export const FEW_RATINGS: PredictionBreakdown = {
  person: 'iara',
  film: 'tt9000601',
  neighbors: 50,
  raters: 4,
  prediction: {
    spread: { min: 7.2, median: 7.2, max: 7.2 },
    sharedFilms: 10,
    raw: 7.2,
    value: 7.2,
    calibration: { films: 0, shift: 0 },
    confidence: {
      value: 0.97,
      deviation: 0,
      residual: 0,
      margin: 1,
      safe: 6.75,
    },
  },
}

export const NO_NEIGHBOURS: PredictionBreakdown = {
  person: 'teo',
  film: 'tt9000601',
  neighbors: 0,
  raters: 0,
  prediction: null,
}
