// What a Série de TV [show] has besides its row in `filmes` (#507, #512):
// its seasons, from its Episódios.

import { Effect } from 'effect'
import { num, numOrNull } from '../sqlite/row.ts'
import type { Connection, SqliteError } from '../sqlite/Sqlite.ts'

/** Season counts for a Cartaz of shows, excluding specials. */
export const seasonsByShow = (db: Connection, ids: readonly string[]) =>
  Effect.gen(function* () {
    const counts = new Map<string, number>()
    if (ids.length)
      for (const row of yield* db.all(
        `SELECT serie_id,count(DISTINCT temporada) AS n FROM episodios
     WHERE serie_id IN (SELECT value FROM json_each(?)) AND temporada > 0
     GROUP BY serie_id`,
        JSON.stringify(ids),
      ))
        counts.set(String(row['serie_id']), num(row, 'n'))
    return counts
  })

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

/** What a card says of a title's kind (#510): a show's last year and
 * seasons; a film has neither. */
export interface TitleSpan {
  readonly kind: 'film' | 'show'
  /** The year a show ended; null for a film or a show still running. */
  readonly endYear: number | null
  /** A show's seasons with episodes, season 0 left out; null for a film. */
  readonly seasons: number | null
}

/** The span of title `id`, of `kind`. */
export const titleSpan = (
  db: Connection,
  id: string,
  kind: 'film' | 'show',
): Effect.Effect<TitleSpan, SqliteError> =>
  kind === 'film'
    ? Effect.succeed({ kind, endYear: null, seasons: null })
    : Effect.gen(function* () {
        const row = yield* db.get('SELECT ano_fim FROM filmes WHERE id = ?', id)
        return {
          kind,
          endYear: row === undefined ? null : numOrNull(row, 'ano_fim'),
          seasons: yield* showSeasons(db, id),
        }
      })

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
