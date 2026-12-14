// MovieLens item-item neighbourhood: a Pessoa's Nota → MovieLens neighbour →
// Candidate (`recomendacao/sinais/vizinhanca.py`).
//
// Each Nota in favour of the Pessoa on a film X (by its percentile on her
// scale), or her stated "ama", is a seed.
// For each neighbour Y of X that is a Candidate, one review Evidence: "deu
// 10 de 10 a X; das 3.104 pessoas que deram 8 ou mais a ele, 64% fizeram o
// mesmo com este" (on the 1 to 10 scale, #272). A Nota under 8 of 10
// that her percentile reads for her says so, and the share says "deram 8
// ou mais a este" (`wording.ts`, #272). The
// strength comes from the base and the lift (the share over the
// Candidate's base rate of 4+, #519), capped by the seed's
// strength; a Nota seed's Decaimento (`decay.ts`) scales the weight. A
// stated rating opens the line as on the content path and has
// the stated seed strength. A rating against is not a seed: liking Y when
// you liked X says nothing about someone who did not like X.

import { Effect } from 'effect'
import { seedDecay } from '../../evidence/decay.ts'
import { makeEvidence, type Evidence } from '../../evidence/Evidence.ts'
import {
  neighborStrength,
  seedStrength,
  type SeedKind,
  tasteNeighborsStrength,
  tmdbRecommendationStrength,
} from '../../evidence/ruler.ts'
import {
  belowNeighborhoodCut,
  filmText,
  neighborhoodText,
  ownScaleText,
  seedText,
  tasteNeighborsText,
  tmdbRecommendationText,
} from '../../evidence/wording.ts'
import { num, numOrNull, text, textOrNull } from '../../sqlite/row.ts'
import type { Strength } from '../../evidence/strength.ts'
import type { Row } from '../../sqlite/Sqlite.ts'
import { kindOf } from '../../sqlite/vocabulary.ts'
import { candidatesJson, scaleOf, type Round, type Signal } from './Signal.ts'
import { displayTitleSql } from '../../catalog/title.ts'
import { factId } from '../../compat/fact-id.ts'
import { predictRatings } from '../taste-neighbors.ts'
import { noNeighbourRowSql } from '../data-guards.ts'

/** The review Evidence of a `vizinhos` row (`candidato`, `fato_id`, `base`,
 * `ambos`, `fonte`, `data`, and the Candidate's `avaliacoes` and `altas`
 * from `altas_movielens`) for a seed of strength `seed`, or none when its
 * base and lift say too little (#519). `line` writes it from the base and
 * the share; `decay` scales the weight. The Escolha de grupo's seeds
 * (`group-pick.ts`) go through it too. */
export const neighborEvidence = (
  round: Round,
  person: string,
  row: Row,
  seed: Strength,
  line: (base: number, both: number) => string,
  decay = 1,
) => {
  const base = num(row, 'base')
  const both = num(row, 'ambos')
  const rated = numOrNull(row, 'avaliacoes')
  const { lift_strong, lift_moderate, lift_weak } = round.weights.neighbors
  const strength = neighborStrength(
    base,
    both,
    rated === null ? null : { rated, high: num(row, 'altas') },
    { strong: lift_strong, moderate: lift_moderate, weak: lift_weak },
    seed,
  )
  if (strength === null) return []
  return [
    makeEvidence({
      person,
      filmId: text(row, 'candidato'),
      text: line(base, both),
      source: text(row, 'fonte'),
      date: text(row, 'data'),
      strength,
      kind: 'review',
      factId: text(row, 'fato_id'),
      base: round.weights.neighbors.weight * decay,
    }),
  ]
}

/** The neighbours of the Pessoa's Notas that are Candidates. The `+`
 * keeps SQLite on the Notas (vizinhos has no index on `vizinho_id`), with
 * the Candidates as a membership test. */
const NEIGHBORS = `
SELECT v.vizinho_id AS candidato, v.fato_id, v.base, v.ambos, v.fonte, v.data,
       a.avaliacoes, a.altas,
       n.nota, n.data AS nota_data, n.sessao, n.par_a_par, n.tipo AS nota_tipo, ${displayTitleSql('f')} AS titulo, f.ano
FROM notas_vigentes n
JOIN vizinhos v ON v.filme_id = n.filme_id
JOIN filmes f   ON f.id = n.filme_id
LEFT JOIN altas_movielens a ON a.filme_id = v.vizinho_id
WHERE n.pessoa = ?1 AND +v.vizinho_id IN (SELECT value FROM json_each(?2))
ORDER BY v.vizinho_id, v.fato_id
`

/** The Nota seed of a neighbourhood row (`nota`, `nota_data`, `sessao`,
 * `par_a_par`, `nota_tipo`, `titulo` and `ano`, which may be null): its
 * strength, the line's opening ("deu 9 de 10 a X (2021)", with her own
 * scale's words) and its Decaimento; null for a Nota against, which seeds
 * nothing. The TMDB recommendations (`tmdb-recommendations.ts`) read their
 * seeds the same way. */
const neighborSeed = (round: Round, person: string, row: Row) => {
  const kind = kindOf(text(row, 'nota_tipo')) as SeedKind
  const rating = num(row, 'nota')
  const [strength, direction] = seedStrength(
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
  if (direction < 0) return null
  const film = filmText(text(row, 'titulo'), numOrNull(row, 'ano'))
  return {
    strength,
    film,
    opening: `${seedText(kind, rating, film)}${ownScaleText(kind, rating, [strength, direction])}`,
    belowCut: belowNeighborhoodCut(kind, rating),
    decay: seedDecay(
      kind,
      text(row, 'nota_data'),
      round.today,
      round.weights.rating_decay,
    ),
  }
}

export const neighbors: Signal = {
  module: 'vizinhanca',
  forPerson: (round, person) =>
    Effect.gen(function* () {
      const rows = yield* round.db.all(NEIGHBORS, person, candidatesJson(round))
      return rows.flatMap((row) => {
        const seed = neighborSeed(round, person, row)
        if (seed === null) return []
        return neighborEvidence(
          round,
          person,
          row,
          seed.strength,
          (base, both) =>
            `${seed.opening}; ${neighborhoodText(base, both, seed.belowCut)}`,
          seed.decay,
        )
      })
    }),
}

// Vizinhos de gosto [taste neighbours] (#174): what the MovieLens users
// closest to the Pessoa gave each Candidate (`../taste-neighbors.ts`).
//
// One review Evidence per Candidate that enough neighbours rated: "23
// pessoas de gosto parecido deram 4,3 em média a este filme". Its base is
// `[taste_neighbors] weight × 2 × (percentile − 0.5)`: for the film above
// her median, against below it, and nothing within `neutral_band` of it.
// It fades with the raters' freshness, the Decaimento of her Notas the
// match rests on, as a Nota seed fades on the content path.
// The strength comes from the ruler, by how many neighbours rated it, how
// much they agree and how many films they share with her.

/** The `fato_id` prefix of the line: one per Pessoa and film. */
export const TASTE_NEIGHBORS_TABLE = 'vizinhos_de_gosto'

export const tasteNeighbors: Signal = {
  module: TASTE_NEIGHBORS_TABLE,
  forPerson: (round, person) =>
    Effect.gen(function* () {
      const { weight, neutral_band } = round.weights.taste_neighbors
      if (!weight) return []
      const origin = yield* round.db.get(
        'SELECT fonte, data FROM fonte_gosto_movielens LIMIT 1',
      )
      if (origin === undefined) return []
      const out: Evidence[] = []
      for (const [filmId, p] of yield* predictRatings(round, person)) {
        const tilt = p.percentile - 0.5
        if (Math.abs(tilt) < neutral_band) continue
        const strength = tasteNeighborsStrength(p.raters, p.spread, p.overlap)
        if (strength === null) continue
        out.push(
          makeEvidence({
            person,
            filmId,
            text: tasteNeighborsText(p.raters, p.meanRating),
            source: text(origin, 'fonte'),
            date: text(origin, 'data'),
            strength,
            kind: 'review',
            factId: factId(TASTE_NEIGHBORS_TABLE, person, filmId),
            base: weight * 2 * tilt * p.freshness,
          }),
        )
      }
      return out
    }),
}

// TMDB recommendations are a weak fallback neighbourhood for films with no
// MovieLens row, whether as the seed or as the recommended Candidate
// (#1406): "deu 9 de 10 a A (2023); o TMDB recomenda este a quem viu A
// (2023)". The seed reads as the MovieLens neighbourhood's
// (`neighborSeed`); the list has no counts, so no lift, and the Força is
// the ruler's `tmdbRecommendationStrength`.

const RECOMMENDATIONS = `
SELECT r.fato_id, r.recomendado_id AS candidato, r.fonte, r.data,
       n.nota, n.data AS nota_data, n.sessao, n.par_a_par, n.tipo AS nota_tipo,
       ${displayTitleSql('f')} AS titulo, f.ano
  FROM notas_vigentes n
  JOIN recomendacoes_tmdb r ON r.filme_id = n.filme_id
  JOIN filmes f ON f.id = n.filme_id
 WHERE n.pessoa = ?1
   AND +r.recomendado_id IN (SELECT value FROM json_each(?2))
   AND ${noNeighbourRowSql('r.filme_id', 'r.recomendado_id')}
 ORDER BY r.filme_id, r.posicao, r.recomendado_id
`

const evidence = (round: Round, person: string, row: Row) => {
  const seed = neighborSeed(round, person, row)
  if (seed === null) return []
  return [
    makeEvidence({
      person,
      filmId: text(row, 'candidato'),
      text: `${seed.opening}; ${tmdbRecommendationText(seed.film)}`,
      source: text(row, 'fonte'),
      date: text(row, 'data'),
      strength: tmdbRecommendationStrength(),
      kind: 'review',
      factId: text(row, 'fato_id'),
      base: round.weights.neighbors.weight * seed.decay,
    }),
  ]
}

export const tmdbRecommendations: Signal = {
  module: 'recomendacoes_tmdb',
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
