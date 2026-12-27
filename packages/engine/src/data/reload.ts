import { Effect } from 'effect'
import { DataStore } from './DataStore.ts'
import { RestartStore } from '../runtime/RestartStore.ts'
import { type Connection, Sqlite } from '../sqlite/Sqlite.ts'
import { reloadEpisodes } from '../episodes/facts.ts'
import { reloadImdb } from '../imports/ratings.ts'
import { reloadLetterboxd } from '../imports/letterboxd.ts'
import { reloadSimkl } from '../imports/backups.ts'
import { reloadTrakt } from '../imports/trakt.ts'
import { reloadPeople } from '../people/facts.ts'
import { reloadFavorites } from '../people/people.ts'
import { keepPeopleRows } from '../people/accounts.ts'
import { dropAbsentSessions, reloadSessions } from '../sessions/facts.ts'
import { migrateDiary } from '../social/diary-migration.ts'
import { reloadFilmLists } from '../social/lists.ts'
import { reloadFollows } from '../social/profile.ts'
import { reloadHeartsComments } from '../social/comments.ts'

// The loaders replace these tables in full. The others also contain facts outside a loader's remit, so seed their
// working copies from the snapshot.
const replaced = [
  'apelidos',
  'vetos',
  'perguntas_abertas',
  'relatos',
  'escolhas_de_grupo',
  'watch_notes',
  'hidden_sessions',
  'follows',
  'itens_letterboxd',
  'film_lists',
  'film_list_items',
  'hearts',
  'public_comments',
  'favorites',
]
const partial = [
  'pessoas',
  'sessoes',
  'notas',
  'ja_visto',
  'declarados',
  'watchlist',
  'episodios_vistos',
  'sessao_presentes',
  'sessao_recomendacao',
  'sessao_casa',
  'reacoes',
]

/** Shadow only the user tables on the writer. The existing loaders can
 * still delete and reinsert, but only differences reach the main WAL.
 * TEMP DDL rolls back with the transaction on any error. */
const stageReload = (db: Connection) =>
  Effect.gen(function* () {
    const publish: string[] = []
    const tables = [...partial, ...replaced]
    for (const table of tables) {
      const schema = yield* db.get(
        "SELECT sql FROM main.sqlite_schema WHERE type = 'table' AND name = ?",
        table,
      )
      const keys = yield* db.all(
        "SELECT name FROM pragma_table_info(?, 'main') WHERE pk > 0 ORDER BY pk",
        table,
      )
      const key = keys.map((row) => String(row['name'])).join(', ')
      yield* db.exec(
        String(schema?.['sql']).replace(/^CREATE TABLE /, 'CREATE TEMP TABLE '),
      )
      if (partial.includes(table))
        yield* db.exec(`INSERT INTO temp.${table} SELECT * FROM main.${table}`)
      publish.push(`
        DELETE FROM main.${table} WHERE (${key}) NOT IN (SELECT ${key} FROM temp.${table});
        INSERT OR REPLACE INTO main.${table}
          SELECT * FROM temp.${table} EXCEPT SELECT * FROM main.${table};`)
    }
    // Session loaders remove the old facts of each session individually.
    for (const table of ['notas', 'ja_visto', 'declarados', 'reacoes'])
      yield* db.exec(`CREATE INDEX temp.${table}_session ON ${table}(sessao)`)
    yield* db.exec(
      'CREATE INDEX temp.ratings_person ON notas(pessoa, filme_id)',
    )
    // Parents can disappear before their children. Check at COMMIT.
    return [
      'PRAGMA defer_foreign_keys = ON;',
      ...publish,
      ...tables.reverse().map((table) => `DROP TABLE temp.${table};`),
    ].join('\n')
  })

// The start-up reload (#104, inventory §6.2). The derived database is built on the Owner's PC (`db:publish`) from a
// snapshot of filmes-dados, while the app keeps writing Pessoas, imports and Sessions on the VPS. A database
// swapped in later lacks those writes, so the app reloads everything that comes from filmes-dados before it serves:
// the loading steps of a rebuild (Python's `10_pessoas`, `31_letterboxd`, `32_trakt`, `40_sessoes`, and `33_imdb`
// since #285, `34_simkl` since #299, `70_film_lists` since #595, `71_hearts_comments` since #601), in that order,
// over the rows the build put there. Every step reads through `DataStore`, so on the sqlite store (#465) the reload
// also heals a crash between users.sqlite's COMMIT and the derived database's. Last, the rows of a Pessoa or a
// Session the store no longer has go (#606).

export interface DataReload {
  /** The Pessoas loaded, by slug. */
  readonly people: readonly string[]
  /** The Sessions loaded, by id. */
  readonly sessions: readonly string[]
}

/** Reloads the database's rows from filmes-dados: every Pessoa (after the Diário's entries left still move into her file,
 * #1744), whom she follows, her Letterboxd, Trakt, IMDb and Simkl imports, every Session, the episode histories (#513),
 * every Lista, the Curtidas and Comentários públicos, and the Favoritos (#1174). All steps share the transaction supplied by
 * the caller. */
const reloadSteps = Effect.gen(function* () {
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

/** Keep the standalone reload operations usable on their own, but lend them the outer writer here. A late failure rolls back
 * every stage. The Diário entries left move into their Pessoa's file first (#1744), in their own commit, before the derived
 * rows are staged. */
export const reloadData = Effect.andThen(
  migrateDiary,
  Effect.flatMap(Sqlite, (sqlite) =>
    sqlite.write((db) =>
      Effect.gen(function* () {
        const publish = yield* stageReload(db)
        const result = yield* Effect.provideService(reloadSteps, Sqlite, {
          ...sqlite,
          write: (step) => step(db),
        })
        yield* db.exec(publish)
        return result
      }),
    ),
  ),
)

/** What the start-up reload did: the reload, or nothing when the derived
 * database already held users.sqlite as it is (`skipped`). */
export interface StartReload extends DataReload {
  readonly skipped: boolean
}

/** The start-up reload, skipped on a restart of the same code on the same
 * derived file when that file already holds every change of users.sqlite
 * (#1800): the mark `RestartStore` keeps says so, and can only lag behind,
 * so any doubt reloads. The Diário's entries left still move first, and a
 * move is a change, which reloads. Without a mark (the git store, a
 * checkout) it always reloads. */
export const reloadIfBehind: Effect.Effect<
  StartReload,
  Effect.Error<typeof reloadData>,
  Effect.Services<typeof reloadData> | DataStore
> = Effect.gen(function* () {
  yield* migrateDiary
  const store = yield* DataStore
  const state = store.state === undefined ? undefined : yield* store.state
  const kept = yield* RestartStore
  if (state !== undefined && (yield* kept.inSync(state)))
    return { skipped: true, people: [], sessions: [] }
  const reloaded = yield* reloadData
  if (state !== undefined) yield* kept.markReloaded(state)
  return { ...reloaded, skipped: false }
})
