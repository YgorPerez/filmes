// Duração máxima [duration]: passes the film that fits the time asked
// (`restricoes/duracao.py`). A film with no runtime in the Catálogo is out:
// nobody can say it fits. A Série de TV fits by its episodes' runtime
// (#512; `Candidate.runtimeMinutes`).

import { Effect } from 'effect'
import { requestLine } from '../../evidence/Evidence.ts'
import { durationText } from '../../evidence/wording.ts'
import { engineError } from '../../runtime/EngineError.ts'
import { pass, type Constraint, type ConstraintModule } from '../constraints.ts'

export interface DurationRequest {
  /** `--duracao-max`: the time there is, in minutes. */
  readonly maxDuration?: number
}

const duration = (max: number): Constraint => ({
  name: 'duration',
  toJson: () => ({ maxMinutes: max }),
  // The Session never stores it (its `max_duration` holds the request); a
  // kept film it removes reads it from here.
  stored: () => ({ name: 'duration', max_minutes: max }),
  result: () => ({}),
  evaluate: (_, films) =>
    Effect.succeed(
      new Map(
        [...films.values()].flatMap((film) =>
          film.runtimeMinutes !== null && film.runtimeMinutes <= max
            ? [
                [
                  film.id,
                  pass([
                    requestLine(
                      film.id,
                      `${film.kind === 'show' ? 'episódios de' : 'duração'} ${durationText(film.runtimeMinutes)}, dentro do limite de ${durationText(max)}`,
                      'IMDb',
                      film.imdbDate,
                      film.id,
                    ),
                  ]),
                ] as const,
              ]
            : [],
        ),
      ),
    ),
})

export const durationModule: ConstraintModule<DurationRequest> = {
  name: 'duration',
  read: ({ maxDuration }) =>
    Effect.gen(function* () {
      if (maxDuration === undefined) return undefined
      if (maxDuration < 1)
        return yield* engineError(
          'invalid_usage',
          '--duracao-max precisa ser 1 minuto ou mais',
        )
      return duration(maxDuration)
    }),
  label: (stored) => `até ${durationText(stored['max_minutes'] as number)}`,
}

// Duração mínima [min_duration]: "nada curto", "pelo menos 2h" (#540). The
// film shorter than the minimum is out. A film with no runtime in the
// Catálogo passes, since nobody can say it is short; that is the opposite
// of the maximum's rule. A short list never relaxes it.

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
