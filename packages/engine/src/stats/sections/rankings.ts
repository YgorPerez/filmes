import { Effect } from 'effect'
import type { Connection, SqliteError, Row } from '../../sqlite/Sqlite.ts'
import { type FilmSet, asJson } from '../film-set.ts'
import {
  ranking,
  type RankingTuning,
  type StatsRanking,
  filmRows,
  rankRows,
} from '../ranking.ts'
import { genreInPortuguese } from '../../catalog/genres.ts'
import { TOP_BILLED } from '../../people/taste-analysis.ts'
import { tagLabels } from '../../catalog/tag-labels.ts'
import { GENOME_MIN_RELEVANCE } from '../../evidence/ruler.ts'
import { moodFilms } from '../../recommendation/constraints/moods.ts'
import { readMoods } from '../../recommendation/moods.ts'
import type { EngineError } from '../../runtime/EngineError.ts'
import { Environment } from '../../runtime/Environment.ts'
import type { Weights } from '../../runtime/Weights.ts'
import { text } from '../../sqlite/row.ts'

// Countries (#615): the País do filme of each of her films (#1155, one
// country per film), as a ranking.

const COUNTRIES = `
SELECT m.film_id AS filme_id, e.id AS chave, e.rotulo
FROM main_countries m JOIN entidades e ON e.id = m.country_id
WHERE m.film_id IN (SELECT value FROM json_each(?2))
`

export const countries = (
  db: Connection,
  set: FilmSet,
  tuning: RankingTuning,
): Effect.Effect<StatsRanking, SqliteError> =>
  ranking(db, set, COUNTRIES, tuning)

// Genres (#615): the IMDb genres of her films, in Portuguese, as a
// ranking. The key stays the IMDb genre.

const GENRES = `
SELECT DISTINCT filme_id, genero AS chave, genero AS rotulo FROM generos_imdb
WHERE filme_id IN (SELECT value FROM json_each(?2))
`

export const genres = (
  db: Connection,
  set: FilmSet,
  tuning: RankingTuning,
): Effect.Effect<StatsRanking, SqliteError> =>
  ranking(db, set, GENRES, tuning, genreInPortuguese)

// Languages (#615): the original languages of her films (P364, as the
// language Restrição reads them), as a ranking.

const LANGUAGES = `
SELECT filme_id, idioma_id AS chave, min(rotulo) AS rotulo
FROM idiomas_originais
WHERE filme_id IN (SELECT value FROM json_each(?2))
GROUP BY filme_id, idioma_id
`

export const languages = (
  db: Connection,
  set: FilmSet,
  tuning: RankingTuning,
): Effect.Effect<StatsRanking, SqliteError> =>
  ranking(db, set, LANGUAGES, tuning)

// Crew (#615): the directors, cast, writers, cinematographers, producers,
// composers and studios of her films, each a ranking. The cast is read as
// the content path reads it: an actor outside the film's first 3 IMDb
// credits does not count, unless IMDb credits no one on the film.

export interface StatsCrew {
  readonly directors: StatsRanking
  readonly cast: StatsRanking
  readonly writers: StatsRanking
  readonly cinematographers: StatsRanking
  readonly producers: StatsRanking
  readonly composers: StatsRanking
  readonly studios: StatsRanking
}

const edges = (predicate: string, filter = '') => `
SELECT DISTINCT a.filme_id, e.id AS chave, e.rotulo
FROM arestas a JOIN entidades e ON e.id = a.entidade_id
WHERE a.predicado = '${predicate}'
  AND a.filme_id IN (SELECT value FROM json_each(?2))${filter}
`

/** Her directors alone, for the comparison of two Pessoas (#622). */
export const directors = (
  db: Connection,
  set: FilmSet,
  tuning: RankingTuning,
): Effect.Effect<StatsRanking, SqliteError> =>
  ranking(db, set, edges('diretor'), tuning)

export const crew = (
  db: Connection,
  set: FilmSet,
  tuning: RankingTuning,
): Effect.Effect<StatsCrew, SqliteError> => {
  const rank = (predicate: string, filter?: string) =>
    ranking(db, set, edges(predicate, filter), tuning)
  return Effect.all(
    {
      directors: directors(db, set, tuning),
      cast: rank('elenco', ` AND ${TOP_BILLED}`),
      writers: rank('roteiro'),
      cinematographers: rank('fotografia'),
      producers: rank('produtor'),
      composers: rank('musica'),
      studios: rank('estudio'),
    },
    { concurrency: 'unbounded' },
  )
}

// Themes (#618): the Tag Genome tags of her films and the Climas, each a
// ranking. A film counts for a tag only when it is one of its own, as the
// Clima reads it (#439): relevance of at least 0.6 and among the film's
// `[mood] genome_own_tags` tags most above the tag's mean. The tag shows
// by its pt-BR label (`config/tag_labels.toml`, #560); one without a label,
// or hidden, is left out, and tags of the same label are one theme, each
// film once (#1239). A Clima has the films "só de um Clima" keeps
// (#444); one of popularity has none to count.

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
    const vocabulary = (yield* readMoods).filter((m) => m.popularity === null)
    const membership = yield* Effect.forEach(
      vocabulary,
      (mood) =>
        Effect.map(
          moodFilms(db, [mood], weights, asJson(set.films), 'few'),
          (of) => ({ mood, of }),
        ),
      { concurrency: 'unbounded' },
    )
    for (const { mood, of } of membership) {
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
    return yield* Effect.all(
      {
        tags: tags(db, set, tuning, weights),
        moods: moods(db, set, tuning, weights),
      },
      { concurrency: 'unbounded' },
    )
  })
