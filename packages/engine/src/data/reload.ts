// The start-up reload (#104, inventory §6.2). The derived database is built
// on servidor-azul (`db:publish`) from a snapshot of filmes-dados, while the
// app keeps writing Pessoas, imports and Sessions on the VPS. A database
// swapped in later lacks those writes, so the app reloads everything that
// comes from filmes-dados before it serves: the loading steps of a rebuild
// (Python's `10_pessoas`, `31_letterboxd`, `32_trakt`, `40_sessoes`, and
// `33_imdb` since #285, `34_simkl` since #299, `70_film_lists` since #595, `71_hearts_comments` since #601),
// in that order, over the rows the build put there.
// Every step reads through `DataStore`, so on the sqlite store (#465) the
// reload also heals a crash between users.sqlite's COMMIT and the derived
// database's. Last, the rows of a Pessoa or a Session the store no longer
// has go (#606).

import { Effect } from 'effect'
import { reloadEpisodes } from '../episodes/facts.ts'
import { reloadImdb } from '../imports/imdb.ts'
import { reloadLetterboxd } from '../imports/letterboxd.ts'
import { reloadSimkl } from '../imports/simkl.ts'
import { reloadTrakt } from '../imports/trakt.ts'
import { reloadPeople } from '../people/facts.ts'
import { reloadFavorites } from '../people/favorites.ts'
import { keepPeopleRows } from '../people/forget-rows.ts'
import { dropAbsentSessions, reloadSessions } from '../sessions/database.ts'
import { migrateDiary } from '../social/diary-migration.ts'
import { reloadFilmLists } from '../social/list-tables.ts'
import { reloadFollows } from '../social/follows.ts'
import { reloadHeartsComments } from '../social/reactions-tables.ts'
import { Sqlite } from '../sqlite/Sqlite.ts'

export interface DataReload {
  /** The Pessoas loaded, by slug. */
  readonly people: readonly string[]
  /** The Sessions loaded, by id. */
  readonly sessions: readonly string[]
}

/** Reloads the database's rows from filmes-dados: every Pessoa (after the
 * Diário's entries left still move into her file, #1744), whom she follows, her Letterboxd, Trakt, IMDb and Simkl
 * imports, every Session, the episode histories (#513), every Lista, the
 * Curtidas and Comentários públicos, and the Favoritos (#1174). Each step is its own
 * write; the app holds its requests until the last one ends. */
export const reloadData = Effect.gen(function* () {
  yield* migrateDiary
  const people = yield* reloadPeople
  yield* reloadFollows
  yield* reloadLetterboxd
  yield* reloadTrakt
  yield* reloadImdb
  yield* reloadSimkl
  const sessions = yield* reloadSessions
  yield* reloadEpisodes
  yield* reloadFilmLists
  yield* reloadHeartsComments
  yield* reloadFavorites
  // A Pessoa or a Session the store no longer has (an account deleted
  // since the build, #606) leaves no row behind.
  yield* (yield* Sqlite).write((db) =>
    Effect.andThen(
      keepPeopleRows(db, people),
      dropAbsentSessions(db, sessions),
    ),
  )
  return { people, sessions } satisfies DataReload
})
