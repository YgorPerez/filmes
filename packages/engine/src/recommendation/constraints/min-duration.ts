// Duração mínima [min_duration]: "nada curto", "pelo menos 2h" (#540). The
// film shorter than the minimum is out. A film with no runtime in the
// Catálogo passes, since nobody can say it is short; that is the opposite
// of the maximum's rule. A short list never relaxes it.

import { Effect } from 'effect'
import { requestLine } from '../../evidence/Evidence.ts'
import { durationText } from '../../evidence/wording.ts'
import { engineError } from '../../runtime/EngineError.ts'
import { pass, type Constraint, type ConstraintModule } from '../constraints.ts'

export interface MinDurationRequest {
  /** The least a film may last, in minutes. */
  readonly minDuration?: number
}

const minDuration = (min: number): Constraint => ({
  name: 'min_duration',
  toJson: () => ({ minMinutes: min }),
  stored: () => ({ name: 'min_duration', min_minutes: min }),
  result: () => ({}),
  evaluate: (_, films) =>
    Effect.succeed(
      new Map(
        [...films.values()].flatMap((film) => {
          if (film.runtimeMinutes === null) return [[film.id, pass()] as const]
          if (film.runtimeMinutes < min) return []
          const line = requestLine(
            film.id,
            `duração ${durationText(film.runtimeMinutes)}, acima do mínimo de ${durationText(min)}`,
            'IMDb',
            film.imdbDate,
            film.id,
          )
          return [[film.id, pass([line])] as const]
        }),
      ),
    ),
})

export const minDurationModule: ConstraintModule<MinDurationRequest> = {
  name: 'min_duration',
  read: ({ minDuration: min }) =>
    Effect.gen(function* () {
      if (min === undefined) return undefined
      if (min < 1)
        return yield* engineError(
          'invalid_usage',
          'a duração mínima precisa ser 1 minuto ou mais',
        )
      return minDuration(min)
    }),
  label: (stored) =>
    `pelo menos ${durationText(stored['min_minutes'] as number)}`,
}
