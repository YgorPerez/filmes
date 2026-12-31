import { Duration, Effect } from 'effect'
import { Environment } from '../runtime/EngineError.ts'
import { cachedShowLanguage, Tmdb } from '../sources/Tmdb.ts'
import { text } from '../sqlite/row.ts'
import { Sqlite } from '../sqlite/Sqlite.ts'
import { OfficialLanguagesToml } from './main-country.ts'

/** Use only the catalog's originals when present. Otherwise a series can
 * recover its language from the cached IMDb lookup, without a network call. */
export const originalLanguages = Effect.fnUntraced(function* (film: string) {
  const sqlite = yield* Sqlite
  const languages = yield* sqlite.read((db) =>
    Effect.map(
      db.all(
        `SELECT DISTINCT lower(codigo) AS code FROM idiomas_originais
           WHERE filme_id = ? AND codigo IS NOT NULL ORDER BY code`,
        film,
      ),
      (rows) => rows.map((row) => text(row, 'code')),
    ),
  )
  if (languages.length) return languages
  const show = yield* sqlite.read((db) =>
    db.all("SELECT id FROM filmes WHERE id = ? AND kind = 'show'", film),
  )
  if (!show.length) return []
  const language = yield* cachedShowLanguage(film)
  return language ? [language] : []
})

/** How long a play waits for TMDB to say the language: the answer is kept, so
 * only the first play of a title waits. */
const ASK_FOR = Duration.millis(1500)

/** The languages of the country a title was made in, by
 * `config/official_languages.toml`; none when the catalog has no country. */
const countryLanguages = Effect.fnUntraced(function* (film: string) {
  const sqlite = yield* Sqlite
  const official = yield* (yield* Environment).readConfig(
    'official_languages',
    OfficialLanguagesToml,
  )
  const rows = yield* sqlite.read((db) =>
    db.all(
      `SELECT DISTINCT lower(i.codigo) AS code
         FROM main_countries m, json_each(?1) language,
              json_each(language.value) country
         JOIN idiomas_originais i ON i.idioma_id = language.key
        WHERE m.film_id = ?2 AND country.value = m.country_id
          AND i.codigo IS NOT NULL ORDER BY code`,
      JSON.stringify(official),
      film,
    ),
  )
  return rows.map((row) => text(row, 'code'))
})

/** The original languages a play goes by, and what they are only `guessed` from
 * (#6130). Without them a player has nothing but the voice that the file starts
 * in, which may be a dub: TMDB is asked before the play starts, and then the
 * country speaks for the title. */
export const playedLanguages = Effect.fnUntraced(function* (film: string) {
  const languages: readonly string[] = yield* originalLanguages(film)
  if (languages.length) return { languages }
  const found = yield* Effect.flatMap(Tmdb, (tmdb) =>
    tmdb.originalLanguage(film),
  ).pipe(
    Effect.timeoutOrElse({
      duration: ASK_FOR,
      orElse: () =>
        Effect.as(Effect.logWarning('original language: timeout'), undefined),
    }),
    Effect.catch((error) =>
      Effect.as(
        Effect.logWarning(`original language: ${error._tag}`),
        undefined,
      ),
    ),
  )
  if (found) return { languages: [found] }
  const spoken = yield* countryLanguages(film)
  return spoken.length
    ? { languages: spoken, guessed: 'country' as const }
    : { languages: spoken, guessed: 'nothing' as const }
})
