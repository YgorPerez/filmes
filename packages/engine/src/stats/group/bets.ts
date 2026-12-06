// The Aposta hit rate of each Pessoa of the group (#613): her acertos and
// fracassos in the group's Sessions, read as the Histórico de apostas reads
// them (`sessions/bet-record.ts`), counted once each, without the
// Decaimento.

import { Effect } from 'effect'
import { pyRound } from '../../compat/number.ts'
import type { YamlMapping } from '../../data/yaml.ts'
import { readRatingScale } from '../../people/rating-scale.ts'
import { Environment } from '../../runtime/Environment.ts'
import { Run } from '../../runtime/Run.ts'
import { betCounts } from '../../sessions/bet-record.ts'
import { Sqlite } from '../../sqlite/Sqlite.ts'

export interface BetHitRate {
  readonly person: string
  readonly successes: number
  readonly failures: number
  /** Acertos over acertos and fracassos, to 4 places; null with neither. */
  readonly rate: number | null
}

/** Each Pessoa's hit rate, in the order asked. */
export const betHitRates = (
  people: ReadonlyArray<string>,
  sessions: ReadonlyArray<{ readonly id: string; readonly front: YamlMapping }>,
) =>
  Effect.gen(function* () {
    const { weights } = yield* Environment
    const { today } = yield* Run
    const counts = yield* (yield* Sqlite).read((db) =>
      Effect.gen(function* () {
        const scales = new Map(
          yield* Effect.forEach(people, (person) =>
            Effect.map(
              readRatingScale(db, person, weights),
              (scale) => [person, scale] as const,
            ),
          ),
        )
        return yield* betCounts(
          { db, today, attendees: people, scales },
          sessions,
        )
      }),
    )
    return people.map((person): BetHitRate => {
      const { successes, failures } = counts.get(person) ?? {
        successes: 0,
        failures: 0,
      }
      const total = successes + failures
      return {
        person,
        successes,
        failures,
        rate: total === 0 ? null : pyRound(successes / total, 4),
      }
    })
  })
