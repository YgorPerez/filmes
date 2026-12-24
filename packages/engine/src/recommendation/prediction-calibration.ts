import { Effect } from 'effect'
import { DataStore } from '../data/DataStore.ts'
import { decodePerson, personFile } from '../people/people.ts'
import { Environment, type EngineError } from '../runtime/EngineError.ts'
import {
  defaultValues,
  foldAdjustments,
  linksOffDefault,
  mergeValues,
  valuesOf,
  type ChoiceValues,
} from './choice-settings.ts'

export const mean = (values: ReadonlyArray<number>): number =>
  values.reduce((sum, value) => sum + value, 0) / values.length

// The Calibração da Nota prevista [prediction calibration] (#210): a line from the taste neighbours' percentile to
// the Pessoa's own, fitted on the films she rated.
//
// Each comparison is one of her Notas: the percentile her neighbours would have given the film had she not rated it
// (`taste-neighbors.ts` leaves the film out when choosing them), and the percentile of her Nota on her scale. Least
// squares gives an offset and a slope; with `n` comparisons the fit weighs n / (n + `[prediction_calibration]
// pseudo_count`), the rest staying the identity, so a Pessoa with few comparable films keeps nearly the neighbours'
// own prediction.

/** One of her Notas: what the neighbours would have predicted (their mean
 * percentile, without her Nota), and the percentile she gave it. */
export interface Comparison {
  readonly predicted: number
  readonly own: number
}

/** Her percentile from the neighbours': `offset + slope × theirs`. */
export interface PredictionCalibration {
  readonly offset: number
  readonly slope: number
  /** How many of her films it was fitted on. */
  readonly films: number
}

const NO_CALIBRATION: PredictionCalibration = {
  offset: 0,
  slope: 1,
  films: 0,
}

/** The least-squares line through the comparisons, shrunk toward the
 * identity by `pseudoCount` films. Without spread in the predictions the
 * slope stays 1 and only the offset moves; a slope below 0, which would
 * turn the prediction upside down, stays 0. */
export const fitCalibration = (
  comparisons: ReadonlyArray<Comparison>,
  pseudoCount: number,
): PredictionCalibration => {
  const n = comparisons.length
  if (n === 0) return NO_CALIBRATION
  const x = mean(comparisons.map((c) => c.predicted))
  const y = mean(comparisons.map((c) => c.own))
  let sxx = 0
  let sxy = 0
  for (const c of comparisons) {
    sxx += (c.predicted - x) ** 2
    sxy += (c.predicted - x) * (c.own - y)
  }
  const fitted = sxx > 1e-12 ? Math.max(0, sxy / sxx) : 1
  const weight = n / (n + pseudoCount)
  return {
    offset: weight * (y - fitted * x),
    slope: 1 + weight * (fitted - 1),
    films: n,
  }
}

/** The neighbours' percentile `p` corrected for her, from 0 to 1. */
export const calibrate = (
  calibration: PredictionCalibration,
  p: number,
): number =>
  Math.min(1, Math.max(0, calibration.offset + calibration.slope * p))

// The values a list ranks with (#1000): the Presentes' Como o app escolhe, read from their files and merged by
// `mergeValues`, and each one's elo weights apart (#1300).

/** The values a list of `attendees` (slugs) ranks with: each one's over
 * the defaults, merged, and the elo weights off the default of each one
 * (`links`). A slug without a file (the MovieLens users of the
 * `evaluate`) counts with the defaults. */
export const attendeeValues = (
  attendees: ReadonlyArray<string>,
): Effect.Effect<
  {
    readonly values: ChoiceValues
    readonly defaults: ChoiceValues
    readonly links: ReadonlyMap<string, Readonly<Record<string, number>>>
  },
  EngineError,
  Environment | DataStore
> =>
  Effect.gen(function* () {
    const defaults = defaultValues((yield* Environment).weights)
    const store = yield* DataStore
    const each = new Map<string, ChoiceValues>()
    for (const slug of attendees) {
      const text = yield* store
        .read(personFile(slug))
        .pipe(Effect.orElseSucceed(() => null))
      const person =
        text === null ? null : yield* decodePerson(personFile(slug), text)
      each.set(
        slug,
        valuesOf(
          defaults,
          person === null
            ? undefined
            : foldAdjustments(defaults, person.settings, person.adjustments),
        ),
      )
    }
    return {
      values: mergeValues(defaults, [...each.values()]),
      defaults,
      links: linksOffDefault(defaults, each),
    }
  })
