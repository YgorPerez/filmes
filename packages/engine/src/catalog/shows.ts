// What a Série de TV [show] has besides its row in `filmes` (#507, #512):
// its seasons, from its Episódios.

import { Effect } from 'effect'
import { num } from '../sqlite/row.ts'
import type { Connection, SqliteError } from '../sqlite/Sqlite.ts'

/** How many seasons show `id` has with episodes, the specials (season 0)
 * left out. */
export const showSeasons = (
  db: Connection,
  id: string,
): Effect.Effect<number, SqliteError> =>
  db
    .get(
      `SELECT count(DISTINCT temporada) AS n FROM episodios
       WHERE serie_id = ? AND temporada > 0`,
      id,
    )
    .pipe(Effect.map((row) => (row === undefined ? 0 : num(row, 'n'))))

/** A show as its Cartaz card says it: "série · 3 temporadas · episódios
 * de ~45 min". */
export const showLine = (
  seasons: number,
  episodeMinutes: number | null,
): string =>
  [
    'série',
    ...(seasons > 0
      ? [`${seasons} ${seasons === 1 ? 'temporada' : 'temporadas'}`]
      : []),
    ...(episodeMinutes ? [`episódios de ~${episodeMinutes} min`] : []),
  ].join(' · ')
