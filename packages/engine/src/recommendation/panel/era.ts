// Novo ↔ Clássico (#486): a bonus on the Regra's score for the film's
// year, never a filter. A positive number pulls the films from `new_from`
// on, a negative one those up to `classic_until` (its table in
// `config/panel.toml`), the first year for ±1 and the second for ±2; the
// bonus is `weight` times the number. A film without a year gets nothing,
// and the year Restrição is not relaxed by this.

import { Effect, Schema } from 'effect'
import { factId, pyInt } from '../../compat/fact-id.ts'
import { makeEvidence, type Evidence } from '../../evidence/Evidence.ts'
import { eraStrength } from '../../evidence/ruler.ts'
import { Environment } from '../../runtime/Environment.ts'
import type { Round } from '../signals/Signal.ts'
import type { Slider } from './Slider.ts'

const Years = Schema.Tuple([Schema.Int, Schema.Int])

const EraToml = Schema.Struct({
  era: Schema.Struct({
    weight: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)),
    new_from: Years,
    classic_until: Years,
  }),
})

type Era = (typeof EraToml.Type)['era']

/** The `fato_id` prefix of the line. */
const ERA_TABLE = 'era'

/** Whether the film's year is the one the number asks for. */
const answers = (year: number, value: number, era: Era): boolean => {
  const reach = Math.min(Math.abs(value), 2) === 1 ? 0 : 1
  return value > 0
    ? year >= era.new_from[reach]
    : year <= era.classic_until[reach]
}

const eraLines = (round: Round, value: number, era: Era): Evidence[] => {
  const end = value > 0 ? 'novo' : 'clássico'
  const out: Evidence[] = []
  for (const [filmId, film] of round.candidates) {
    if (film.year === null || !answers(film.year, value, era)) continue
    out.push(
      makeEvidence({
        person: null,
        filmId,
        text: `de ${film.year}, pedido ${end}`,
        source: 'IMDb',
        date: film.imdbDate,
        strength: eraStrength(),
        kind: 'metadata',
        factId: factId(ERA_TABLE, filmId, pyInt(value)),
        base: era.weight * Math.abs(value),
        countsAsFact: false,
      }),
    )
  }
  return out
}

export const era: Slider<'era'> = {
  name: 'era',
  forFilm: (round: Round, value: number) =>
    Effect.gen(function* () {
      if (value === 0) return []
      const { era } = yield* (yield* Environment).readConfig('panel', EraToml)
      return era.weight === 0 ? [] : eraLines(round, value, era)
    }),
}
