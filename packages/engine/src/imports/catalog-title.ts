// A film by its title and year in the Catálogo, offline (#645): the title
// matched whole as the Catálogo search matches it (`searchKey`: no case,
// accents nor punctuation), the year within ± 1 as the Letterboxd import
// takes it, the exact year winning. Two films at the same distance are
// ambiguous, and the row goes on to the resolution chain and its queue.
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
      'SELECT id, titulo, ano FROM filmes WHERE ano IN (SELECT value FROM json_each(?)) ORDER BY id',
      JSON.stringify([...years]),
    ),
    (rows) => {
      const index = new Map<string, string[]>()
      for (const row of rows) {
        const key = `${searchKey(String(row.titulo))}|${String(row.ano)}`
        const ids = index.get(key)
        if (ids) ids.push(String(row.id))
        else index.set(key, [String(row.id)])
      }
      return index
    },
  )

const only = (ids: readonly string[]): string | null =>
  ids.length === 1 ? (ids[0] ?? null) : null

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
    return rows.map((row) => {
      const id =
        row.byCatalogTitle && row.year !== null
          ? found.get(titledKey({ title: row.name, year: row.year }))
          : undefined
      return id === undefined ? row : { ...row, imdb: id }
    })
  })
