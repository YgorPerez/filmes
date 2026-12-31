import { Duration, Effect } from 'effect'
import { BackgroundReads } from '../runtime/BackgroundReads.ts'
import { Environment } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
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

/** How long a play waits for TMDB to say the language. */
const ASK_FOR = Duration.millis(1500)

/** The original language TMDB gives, whose answer is kept. One play of a title
 * waits for it: a late answer is there for the plays after it, and one that did
 * not come is not asked for again for some minutes. */
const askedLanguage = Effect.fnUntraced(function* (film: string) {
  const ask = Effect.gen(function* () {
    const value = yield* (yield* Tmdb).originalLanguage(film)
    const failure = value ? undefined : yield* (yield* Run).failure
    if (failure) yield* Effect.logWarning(`original language: ${failure}`)
    return { value, complete: !failure }
  }).pipe(
    Effect.catch((error) =>
      Effect.as(Effect.logWarning(`original language: ${error._tag}`), {
        value: undefined,
        complete: false,
      }),
    ),
  )
  const reads = yield* BackgroundReads
  const read = yield* reads.waitOnce(`original-language:${film}`, ASK_FOR, ask)
  if (read !== 'late') return read?.value
  yield* Effect.logWarning('original language: timeout')
})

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
  const found = yield* askedLanguage(film)
  if (found) return { languages: [found] }
  const spoken = yield* countryLanguages(film)
  return spoken.length
    ? { languages: spoken, guessed: 'country' as const }
    : { languages: spoken, guessed: 'nothing' as const }
})
