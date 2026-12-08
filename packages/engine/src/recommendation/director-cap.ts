// At most `[director_cap] max_films` films by the same director in a
// Session's list (#1115, map #1070). A film whose director is already there
// that many times waits below the list, and the next film takes its place;
// a film with several directors counts for each. The films already placed
// (the Mantidos, an Indicação, the Aposta) count and never leave by it. It
// only reorders: a list that cannot fill within the cap fills anyway.

import { Effect } from 'effect'
import { text } from '../sqlite/row.ts'
import type { Connection, SqliteError } from '../sqlite/Sqlite.ts'

/** Given the films already on the list, whether the next film may join it
 * without passing the cap; each film it admits counts from then on. */
export type DirectorCap = (
  present: ReadonlyArray<string>,
) => Effect.Effect<
  (filmId: string) => Effect.Effect<boolean, SqliteError>,
  SqliteError
>

/** The cap for one Recomendação, with each film's directors read once. */
export const makeDirectorCap = (db: Connection, max: number): DirectorCap => {
  const known = new Map<string, ReadonlyArray<string>>()
  const directorsOf = (filmId: string) =>
    Effect.gen(function* () {
      const cached = known.get(filmId)
      if (cached !== undefined) return cached
      const directors = (yield* db.all(
        "SELECT DISTINCT entidade_id FROM arestas WHERE filme_id = ? AND predicado = 'diretor'",
        filmId,
      )).map((row) => text(row, 'entidade_id'))
      known.set(filmId, directors)
      return directors
    })
  return (present) =>
    Effect.gen(function* () {
      const counts = new Map<string, number>()
      const count = (directors: ReadonlyArray<string>) => {
        for (const d of directors) counts.set(d, (counts.get(d) ?? 0) + 1)
      }
      for (const filmId of present) count(yield* directorsOf(filmId))
      return (filmId) =>
        Effect.gen(function* () {
          const directors = yield* directorsOf(filmId)
          if (directors.some((d) => (counts.get(d) ?? 0) >= max)) return false
          count(directors)
          return true
        })
    })
}
