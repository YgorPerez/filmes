// What the Galeria's poster says of her lists (#566): for each film on one
// of her Watchlists, the Lista do filmes (`filmes`), which she edits there,
// or else the service whose imported list has it, removed only there.

import { Effect } from 'effect'
import type { DataStore } from '../data/DataStore.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import type { Environment } from '../runtime/Environment.ts'
import { text } from '../sqlite/row.ts'
import { Sqlite, type SqliteError } from '../sqlite/Sqlite.ts'
import { resolvePerson } from './people.ts'
import type { PersonRatingsOfRequest } from './rating.ts'
import { FILMES_SOURCE, WATCHLIST_SERVICES } from './watchlist.ts'

/** The list a film is on: `filmes`, or the imported service's name
 * ("Letterboxd", "Trakt", "Simkl", "TV Time"). */
export type WatchlistMark = string

/** The list of each of the films on one of hers; her Lista do filmes wins
 * over an imported one, and of these the latest entry. */
export const personWatchlistOf = (
  request: PersonRatingsOfRequest,
): Effect.Effect<
  Readonly<Record<string, WatchlistMark>>,
  EngineError | SqliteError,
  Sqlite | Environment | DataStore
> =>
  Effect.gen(function* () {
    const person = yield* resolvePerson(request.person)
    const films = [...new Set(request.films)]
    if (films.length === 0) return {}
    const rows = yield* (yield* Sqlite).read((db) =>
      db.all(
        `SELECT filme_id, fato_id FROM watchlist
         WHERE pessoa = ? AND filme_id IN (${films.map(() => '?').join(', ')})
         ORDER BY fato_id LIKE '${FILMES_SOURCE}:%' DESC, data DESC, fato_id`,
        person.slug,
        ...films,
      ),
    )
    const marks: Record<string, WatchlistMark> = {}
    for (const row of rows) {
      const film = text(row, 'filme_id')
      const id = text(row, 'fato_id')
      const source = id.slice(0, id.indexOf(':'))
      marks[film] ??=
        source === FILMES_SOURCE
          ? FILMES_SOURCE
          : (WATCHLIST_SERVICES[source] ?? source)
    }
    return marks
  })
