// The Lista da Casa (#502): in a Session of a Casa, each film on the Casa's
// list gets the line "na lista da Casa (Iara pôs)" and the bonus
// `[household_list] weight` on the Regra's score, as a Clima's. It is not
// a Fato and changes nobody's utility: a Já visto still weighs against.

import { Effect } from 'effect'
import { factId } from '../../compat/fact-id.ts'
import { makeEvidence } from '../../evidence/Evidence.ts'
import { householdListStrength } from '../../evidence/ruler.ts'
import type { Signal } from './Signal.ts'

/** The `fato_id` prefix of the line, which the Session keeps apart. */
export const HOUSEHOLD_LIST_TABLE = 'household_list'

export const householdList: Signal = {
  module: 'lista_da_casa',
  forFilm: (round) =>
    Effect.succeed(
      [...(round.householdList ?? [])]
        .filter(([film]) => round.candidates.has(film))
        .map(([filmId, by]) =>
          makeEvidence({
            person: null,
            filmId,
            text: `na lista da Casa (${by} pôs)`,
            source: 'Casa',
            date: round.today,
            strength: householdListStrength(),
            kind: 'metadata',
            factId: factId(HOUSEHOLD_LIST_TABLE, filmId),
            base: round.weights.household_list.weight,
            countsAsFact: false,
          }),
        ),
    ),
}
