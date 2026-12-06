// Época do grupo (#536): a film older than what the Presentes usually see
// loses `[era] weight` from the Regra's score, with the line "mais antigo
// do que o grupo costuma ver". The floor is the `percentile` of the years
// of the films they have a Nota or a Já visto for, pooled (each film once);
// with fewer than `min_films` of them it is `default_floor`. A film line
// about no one: never removes the film and is not a Fact. A request that
// speaks of the year (a year Restrição, or the Novo ↔ Clássico slider of
// map #455) replaces it: the round then has `yearAsked`.

import { Effect } from 'effect'
import { factId, pyInt } from '../../compat/fact-id.ts'
import { makeEvidence } from '../../evidence/Evidence.ts'
import { groupEraStrength } from '../../evidence/ruler.ts'
import { num } from '../../sqlite/row.ts'
import type { Round, Signal } from './Signal.ts'

/** The `fato_id` prefix of the line. */
const GROUP_ERA_TABLE = 'epoca_do_grupo'

const TEXT = 'mais antigo do que o grupo costuma ver'

/** The release years of the films the Presentes have seen, oldest first. */
const yearsSeen = (round: Round) =>
  Effect.map(
    round.db.all(
      `SELECT f.ano FROM filmes f
        WHERE f.ano IS NOT NULL
          AND f.id IN (SELECT filme_id FROM ja_vistos
                        WHERE pessoa IN (SELECT value FROM json_each(?)))
        ORDER BY f.ano`,
      JSON.stringify(round.attendees),
    ),
    (rows) => rows.map((row) => num(row, 'ano')),
  )

/** The year a film must reach not to lose the penalty. */
const eraFloor = (round: Round) =>
  Effect.map(yearsSeen(round), (years) => {
    const { percentile, min_films, default_floor } = round.weights.era
    if (years.length < min_films) return default_floor
    return years[Math.floor(percentile * (years.length - 1))] ?? default_floor
  })

export const groupEra: Signal = {
  module: 'epoca_do_grupo',
  forFilm: (round) =>
    Effect.gen(function* () {
      const { weight } = round.weights.era
      if (!weight || round.yearAsked || round.candidates.size === 0) return []
      const floor = yield* eraFloor(round)
      return [...round.candidates.values()]
        .filter((film) => film.year !== null && film.year < floor)
        .map((film) =>
          makeEvidence({
            person: null,
            filmId: film.id,
            text: TEXT,
            source: null,
            date: round.today,
            strength: groupEraStrength(),
            kind: 'metadata',
            factId: factId(GROUP_ERA_TABLE, film.id, pyInt(floor)),
            base: -weight,
            countsAsFact: false,
          }),
        )
    }),
}
