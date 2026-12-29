import { Effect } from 'effect'
import { cachedShowLanguage } from '../sources/Tmdb.ts'
import { text } from '../sqlite/row.ts'
import { Sqlite } from '../sqlite/Sqlite.ts'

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
