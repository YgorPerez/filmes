// TMDB recommendations are a weak fallback neighbourhood for films with no
// MovieLens row, whether as the seed or as the recommended Candidate.

import { Effect } from 'effect'
import { seedDecay } from '../../evidence/decay.ts'
import { makeEvidence } from '../../evidence/Evidence.ts'
import { seedStrength, type SeedKind } from '../../evidence/ruler.ts'
import { filmText, ownScaleText, seedText } from '../../evidence/wording.ts'
import { num, text, textOrNull } from '../../sqlite/row.ts'
import type { Row } from '../../sqlite/Sqlite.ts'
import { kindOf } from '../../sqlite/vocabulary.ts'
import { candidatesJson, scaleOf, type Round, type Signal } from './Signal.ts'
import { displayTitleSql } from '../../catalog/title.ts'

const RECOMMENDATIONS = `
SELECT r.fato_id, r.recomendado_id AS candidato, r.fonte, r.data,
       n.nota, n.data AS nota_data, n.sessao, n.par_a_par, n.tipo AS nota_tipo,
       ${displayTitleSql('f')} AS titulo, f.ano
  FROM notas_vigentes n
  JOIN recomendacoes_tmdb r ON r.filme_id = n.filme_id
  JOIN filmes f ON f.id = n.filme_id
 WHERE n.pessoa = ?1
   AND +r.recomendado_id IN (SELECT value FROM json_each(?2))
   AND NOT EXISTS (
     SELECT 1 FROM vizinhos v
      WHERE v.filme_id IN (r.filme_id, r.recomendado_id)
         OR v.vizinho_id IN (r.filme_id, r.recomendado_id)
   )
 ORDER BY r.filme_id, r.posicao, r.recomendado_id
`

const evidence = (round: Round, person: string, row: Row) => {
  const kind = kindOf(text(row, 'nota_tipo')) as SeedKind
  const rating = num(row, 'nota')
  const [seed, direction] = seedStrength(
    kind,
    scaleOf(round, person),
    rating,
    text(row, 'nota_data'),
    round.today,
    {
      fromFeedback: textOrNull(row, 'sessao') !== null,
      pairwise: num(row, 'par_a_par') === 1,
    },
  )
  if (direction < 0) return []

  const film = filmText(text(row, 'titulo'), num(row, 'ano'))
  const own = ownScaleText(kind, rating, [seed, direction])
  return [
    makeEvidence({
      person,
      filmId: text(row, 'candidato'),
      text: `${seedText(kind, rating, film)}${own}; o TMDB recomenda este a quem viu ${film}`,
      source: text(row, 'fonte'),
      date: text(row, 'data'),
      strength: 'weak',
      kind: 'review',
      factId: text(row, 'fato_id'),
      base:
        round.weights.neighbors.weight *
        seedDecay(
          kind,
          text(row, 'nota_data'),
          round.today,
          round.weights.rating_decay,
        ),
    }),
  ]
}

export const tmdbRecommendations: Signal = {
  module: 'tmdb_recommendations',
  forPerson: (round, person) =>
    Effect.gen(function* () {
      const rows = yield* round.db.all(
        RECOMMENDATIONS,
        person,
        candidatesJson(round),
      )
      return rows.flatMap((row) => evidence(round, person, row))
    }),
}
