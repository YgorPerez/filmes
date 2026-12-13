// A Pessoa's Nota prevista on some films of the Catálogo, as the
// Recomendação gives it (taste neighbours and the Calibração), for the pages
// that show it outside a Sessão: the Lançamentos (#640) and the Galeria's
// "Nota prevista" order (#1543), with its confidence and safe score
// (#1702). No Evidence, no Fato.

import { Effect } from 'effect'
import { pyRound } from '../compat/index.ts'
import { readRatingScale } from '../people/rating-scale.ts'
import { catalogFilm, type Candidate } from '../recommendation/candidates.ts'
import { resolvePanel } from '../recommendation/panel.ts'
import type { Round } from '../recommendation/signals/Signal.ts'
import {
  predictionConfidence,
  type PredictionConfidence,
} from '../recommendation/prediction-confidence.ts'
import { predictRatings } from '../recommendation/taste-neighbors.ts'
import { Environment } from '../runtime/Environment.ts'
import { Run } from '../runtime/Run.ts'
import type { Connection } from '../sqlite/Sqlite.ts'

/** A Nota prevista outside a Sessão: the prediction, 1 to 10 with two
 * decimals, how sure it is and its safe score (`prediction-confidence.ts`). */
export interface Predicted extends PredictionConfidence {
  readonly value: number
}

/** The viewer's Nota prevista on each of `films`, by tconst; a film with
 * none is absent. */
export const predictedFor = (
  db: Connection,
  viewer: string,
  films: ReadonlyArray<Candidate>,
) =>
  Effect.gen(function* () {
    const { weights } = yield* Environment
    const run = yield* Run
    const round: Round = {
      db,
      weights,
      today: run.today,
      candidates: new Map(films.map((film) => [film.id, film])),
      attendees: [viewer],
      moods: [],
      panel: (yield* resolvePanel(undefined)).values,
      tags: [],
      scales: new Map([[viewer, yield* readRatingScale(db, viewer, weights)]]),
    }
    const predictions = yield* predictRatings(round, viewer)
    return new Map(
      [...predictions].map(([id, p]) => {
        const value = pyRound(p.value, 2)
        const predicted: Predicted = {
          value,
          ...predictionConfidence(
            { value, raters: p.raters, deviation: p.deviation },
            weights.prediction_confidence,
          ),
        }
        return [id, predicted] as const
      }),
    )
  })

/** The viewer's Nota prevista on the Catálogo's films of `ids`. */
export const predictedOn = (
  db: Connection,
  viewer: string,
  ids: ReadonlyArray<string>,
) =>
  Effect.gen(function* () {
    const films: Candidate[] = []
    for (const id of ids) {
      const film = yield* catalogFilm(db, id)
      if (film !== undefined) films.push(film)
    }
    return yield* predictedFor(db, viewer, films)
  })
