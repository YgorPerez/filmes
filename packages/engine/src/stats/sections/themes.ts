// Themes (#618): the Tag Genome tags of her films and the Climas, each a
// ranking. A film counts for a tag only when it is one of its own, as the
// Clima reads it (#439): relevance of at least 0.6 and among the film's
// `[mood] genome_own_tags` tags most above the tag's mean. The tag shows
// by its pt-BR label (`config/tag_labels.toml`, #560); one without a label,
// or hidden, is left out, and tags of the same label are one theme, each
// film once (#1239). A Clima has the films "só de um Clima" keeps
// (#444); one of popularity has none to count.

import { Effect } from 'effect'
import { tagLabels } from '../../catalog/tag-labels.ts'
import { GENOME_MIN_RELEVANCE } from '../../evidence/ruler.ts'
import { moodFilms } from '../../recommendation/constraints/only-mood.ts'
import { readMoods } from '../../recommendation/moods.ts'
import type { EngineError } from '../../runtime/EngineError.ts'
import { Environment } from '../../runtime/Environment.ts'
import type { Weights } from '../../runtime/Weights.ts'
import type { Connection, Row, SqliteError } from '../../sqlite/Sqlite.ts'
import { text } from '../../sqlite/row.ts'
import { asJson, type FilmSet } from '../film-set.ts'
import {
  filmRows,
  rankRows,
  ranking,
  type RankingTuning,
  type StatsRanking,
} from '../ranking.ts'

export interface StatsThemes {
  /** Her films' own genome tags; the key is the tag, in English. */
  readonly tags: StatsRanking
  /** The Climas; the key is the Clima's name. */
  readonly moods: StatsRanking
}

const ownTags = (positions: number) => `
SELECT DISTINCT g.filme_id, g.tag AS chave, g.tag AS rotulo
FROM genoma g JOIN posicoes_das_tags p
  ON p.fonte = 'genoma' AND p.filme_id = g.filme_id AND p.tag = g.tag
WHERE g.relevancia >= ${GENOME_MIN_RELEVANCE} AND p.posicao <= ${positions}
  AND g.filme_id IN (SELECT value FROM json_each(?2))
`

const tags = (
  db: Connection,
  set: FilmSet,
  tuning: RankingTuning,
  weights: Weights,
): Effect.Effect<StatsRanking, EngineError | SqliteError, Environment> =>
  Effect.gen(function* () {
    const { labels } = yield* tagLabels
    return yield* ranking(
      db,
      set,
      ownTags(weights.mood.genome_own_tags),
      tuning,
      (tag) => labels.get(tag),
      // Two tags of one label ("kids", "children": crianças) are one theme.
      true,
    )
  })

const moods = (
  db: Connection,
  set: FilmSet,
  tuning: RankingTuning,
  weights: Weights,
): Effect.Effect<StatsRanking, EngineError | SqliteError, Environment> =>
  Effect.gen(function* () {
    const films = yield* filmRows(db, set)
    const rows: Array<Row> = []
    for (const mood of yield* readMoods) {
      if (mood.popularity !== null) continue
      const of = yield* moodFilms(db, [mood], weights, asJson(set.films), 'few')
      for (const row of films)
        if (of.has(text(row, 'filme_id')))
          rows.push({ ...row, chave: mood.name, rotulo: mood.name })
    }
    return rankRows(rows, tuning)
  })

export const themes = (
  db: Connection,
  set: FilmSet,
  tuning: RankingTuning,
): Effect.Effect<StatsThemes, EngineError | SqliteError, Environment> =>
  Effect.gen(function* () {
    const { weights } = yield* Environment
    return yield* Effect.all({
      tags: tags(db, set, tuning, weights),
      moods: moods(db, set, tuning, weights),
    })
  })
