import { Effect } from 'effect'
import { numOrNull } from '../sqlite/row.ts'
import { Sqlite } from '../sqlite/Sqlite.ts'

/** How long a film lasts by the catalog, in ms, or the one episode with that
 * number in its season: never the show's own length, which is often of all its
 * episodes together. Undefined when nobody knows it. */
export const titleLength = Effect.fnUntraced(function* ({
  film,
  season,
  episode,
}: {
  film: string
  season?: number
  episode?: number
}) {
  const sqlite = yield* Sqlite
  const rows = yield* sqlite.read((db) =>
    season === undefined || episode === undefined
      ? db.all(
          "SELECT duracao_min FROM filmes WHERE id = ? AND kind = 'film'",
          film,
        )
      : db.all(
          `SELECT duracao_min FROM episodios
             WHERE serie_id = ? AND temporada = ? AND numero = ?`,
          film,
          season,
          episode,
        ),
  )
  const [row, another] = rows
  const minutes = row && !another && numOrNull(row, 'duracao_min')
  return minutes ? minutes * 60_000 : undefined
})
