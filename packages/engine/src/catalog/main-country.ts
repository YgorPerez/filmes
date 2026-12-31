import { Effect, Schema } from 'effect'
import { Environment, type EngineError } from '../runtime/EngineError.ts'
import type { Connection, SqliteError } from '../sqlite/Sqlite.ts'

// `24_main_country` (#1155): the País do filme, one country per film. Among the film's `pais` edges (P495), it is
// the one where an original language of the film (`idiomas_originais`) is official, by
// `config/official_languages.toml`; when two or more of its countries qualify, or none, the first listed (the order
// the edges were loaded in). The Wikidata dumps carry no country for the production company (P272's P17), so that
// step of the rule is skipped.

/** `config/official_languages.toml`: a language's Wikidata item → the
 * items of the countries where it is official. */
export const OfficialLanguagesToml = Schema.Record(
  Schema.String,
  Schema.Array(Schema.String),
)

const MAIN_COUNTRIES_SQL = `
  WITH official AS (
    SELECT language.key AS language_id, country.value AS country_id
    FROM json_each(?1) language, json_each(language.value) country
  ),
  listed AS (
    SELECT filme_id, entidade_id, min(rowid) AS place
    FROM arestas WHERE predicado = 'pais'
    GROUP BY filme_id, entidade_id
  ),
  spoken AS (
    SELECT DISTINCT l.filme_id, l.entidade_id
    FROM listed l
    JOIN idiomas_originais i ON i.filme_id = l.filme_id
    JOIN official o ON o.language_id = i.idioma_id AND o.country_id = l.entidade_id
  ),
  only_one AS (
    SELECT filme_id, min(entidade_id) AS country_id
    FROM spoken GROUP BY filme_id HAVING count(*) = 1
  ),
  first_listed AS (
    SELECT filme_id, entidade_id, min(place) FROM listed GROUP BY filme_id
  )
  INSERT INTO main_countries (film_id, country_id)
  SELECT f.filme_id, coalesce(o.country_id, f.entidade_id)
  FROM first_listed f LEFT JOIN only_one o ON o.filme_id = f.filme_id`

/** Loads the País do filme of every title with a `pais` edge. */
export const loadMainCountries = (
  db: Connection,
): Effect.Effect<void, EngineError | SqliteError, Environment> =>
  Effect.gen(function* () {
    const official = yield* (yield* Environment).readConfig(
      'official_languages',
      OfficialLanguagesToml,
    )
    yield* db.run(MAIN_COUNTRIES_SQL, JSON.stringify(official))
  })
