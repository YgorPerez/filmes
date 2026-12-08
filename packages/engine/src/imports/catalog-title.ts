// A film by its title and year in the Catálogo, offline (#645): any title
// of the film in `titulos` (the Brazilian, the original, IMDb's and the
// others the sources bring, as the search reads them since #469, #1089)
// matched whole as the Catálogo search matches it (`searchKey`: no case,
// accents nor punctuation), the year within ± 1 as the Letterboxd import
// takes it, the exact year winning. Two films at the same distance are
// ambiguous, and the row goes on to the resolution chain and its queue.
//
// A row with no year (the Netflix history's, #644) takes the one film of
// any year with a title that is the row's whole, folded: the "exact" match of
// the Catálogo search. Two films, or none, and it waits in the queue.
import { Effect } from 'effect'
import { searchKey } from '../catalog/search-key.ts'
import type { Connection, SqliteError } from '../sqlite/Sqlite.ts'
import type { LetterboxdRow } from './letterboxd-export.ts'

export interface TitledFilm {
  readonly title: string
  readonly year: number
}

/** The Catálogo's films of the years around the wanted ones, by
 * `<searchKey(title)>|<year>`. */
const filmsAround = (
  db: Connection,
  years: ReadonlySet<number>,
): Effect.Effect<Map<string, string[]>, SqliteError> =>
  Effect.map(
    db.all(
      `SELECT DISTINCT f.id, t.chave, f.ano FROM filmes f
       JOIN titulos t ON t.filme_id = f.id
       WHERE f.ano IN (SELECT value FROM json_each(?)) AND t.chave <> ''
       ORDER BY f.id, t.chave`,
      JSON.stringify([...years]),
    ),
    (rows) => {
      const index = new Map<string, string[]>()
      for (const row of rows) {
        const key = `${String(row.chave)}|${String(row.ano)}`
        const ids = index.get(key)
        if (ids) ids.push(String(row.id))
        else index.set(key, [String(row.id)])
      }
      return index
    },
  )

const only = (ids: readonly string[]): string | null =>
  ids.length === 1 ? String(ids[0]) : null

/** Each wanted film's tconst, when one film alone answers; by
 * `<title>|<year>` as `titledKey` writes it. */
export const filmsByTitle = (
  db: Connection,
  wanted: readonly TitledFilm[],
): Effect.Effect<Map<string, string>, SqliteError> =>
  Effect.gen(function* () {
    const found = new Map<string, string>()
    if (wanted.length === 0) return found
    const years = new Set(
      wanted.flatMap((f) => [f.year - 1, f.year, f.year + 1]),
    )
    const index = yield* filmsAround(db, years)
    for (const film of wanted) {
      const key = searchKey(film.title)
      const at = (year: number) => index.get(`${key}|${year}`) ?? []
      const exact = at(film.year)
      const id =
        exact.length > 0
          ? only(exact)
          : only([...at(film.year - 1), ...at(film.year + 1)])
      if (id !== null) found.set(titledKey(film), id)
    }
    return found
  })

export const titledKey = (film: TitledFilm): string =>
  `${film.title}|${film.year}`

/** Each title's tconst when one film of the Catálogo, of any year, has it
 * among its titles whole, folded (`searchKey`); by `searchKey(title)`. One pass over the
 * Catálogo for all of them. */
const filmsByAnyTitle = (
  db: Connection,
  titles: readonly string[],
): Effect.Effect<Map<string, string>, SqliteError> =>
  Effect.gen(function* () {
    const keys = [...new Set(titles.map(searchKey))].filter((k) => k !== '')
    const found = new Map<string, string>()
    if (keys.length === 0) return found
    const rows = yield* db.all(
      `SELECT DISTINCT filme_id AS id, chave AS k FROM titulos
       WHERE chave IN (SELECT value FROM json_each(?)) ORDER BY filme_id`,
      JSON.stringify(keys),
    )
    const ids = new Map<string, string[]>()
    for (const row of rows) {
      const key = String(row.k)
      ids.set(key, [...(ids.get(key) ?? []), String(row.id)])
    }
    for (const [key, films] of ids) {
      const id = only(films)
      if (id !== null) found.set(key, id)
    }
    return found
  })

/** The rows, those that look first at the Catálogo's titles with the film
 * named when one answers. */
export const withCatalogTitles = (
  db: Connection,
  rows: readonly LetterboxdRow[],
): Effect.Effect<LetterboxdRow[], SqliteError> =>
  Effect.gen(function* () {
    const wanted = rows.flatMap((row) =>
      row.byCatalogTitle && !row.imdb && row.year !== null
        ? [{ title: row.name, year: row.year }]
        : [],
    )
    const found = yield* filmsByTitle(db, wanted)
    const anyYear = yield* filmsByAnyTitle(
      db,
      rows.flatMap((row) => (row.byAnyTitle && !row.imdb ? [row.name] : [])),
    )
    return rows.map((row) => {
      const id = row.imdb
        ? undefined
        : row.byAnyTitle
          ? anyYear.get(searchKey(row.name))
          : row.byCatalogTitle && row.year !== null
            ? found.get(titledKey({ title: row.name, year: row.year }))
            : undefined
      return id === undefined ? row : { ...row, imdb: id }
    })
  })
