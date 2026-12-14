// Each progress item keeps its full counts. Read the display titles of
// just the two previews, in one batch for the whole section (#1693).
import { Effect } from 'effect'
import { displayTitleSql } from '../../catalog/title.ts'
import type { Connection } from '../../sqlite/Sqlite.ts'
import { numOrNull, text } from '../../sqlite/row.ts'
import { asJson, type FilmSet } from '../film-set.ts'

export interface ProgressFilm {
  readonly filmId: string
  /** Null for a film the Catálogo no longer has. */
  readonly title: string | null
  readonly year: number | null
  /** In the period's film set, with the same audience as the counts. */
  readonly seen: boolean
}

export const withProgress = <A>(
  db: Connection,
  set: FilmSet,
  groups: readonly { item: A; films: readonly string[] }[],
  maxFilms: number,
) =>
  Effect.gen(function* () {
    const watched = new Set(set.films)
    const previews = groups.map(({ item, films }) => {
      const seen = films.filter((id) => watched.has(id))
      const missing = films.filter((id) => !watched.has(id))
      return {
        item,
        seen: seen.length,
        total: films.length,
        ids: [...missing.slice(0, 10), ...seen.slice(0, maxFilms)],
      }
    })
    const ids = [...new Set(previews.flatMap((p) => p.ids))]
    const rows =
      ids.length === 0
        ? []
        : yield* db.all(
            `SELECT f.id, ${displayTitleSql('f')} AS titulo, f.ano
     FROM filmes f WHERE f.id IN (SELECT value FROM json_each(?))`,
            asJson(ids),
          )
    const catalog = new Map(rows.map((row) => [text(row, 'id'), row]))
    return previews.map(({ item, seen, total, ids }) => ({
      ...item,
      seen,
      total,
      titles: ids.map((filmId): ProgressFilm => {
        const row = catalog.get(filmId)
        return {
          filmId,
          seen: watched.has(filmId),
          title: row ? text(row, 'titulo') : null,
          year: row ? numOrNull(row, 'ano') : null,
        }
      }),
    }))
  })
