// The derived database's rows of Pessoas that are gone (#606): every table
// with a `pessoa` column holds a Pessoa of filmes-dados (taste, imports,
// Sessions' Presentes and reactions), and `pessoas` holds her by slug. The
// social tables of map #459 name her by their own columns: her watches that
// were Diário entries (`watch_notes`, by `entry`), the Seguir either way (`follows`) and her Listas
// (`film_lists.owner`, with their `film_list_items`), her Curtidas
// (`hearts.person`) and her Comentários públicos (`public_comments.author`),
// with the others' on her entries, Listas and watched marks (`seen:`), and her Favoritos
// (`favorites.person`). The
// account deletion drops those of the Pessoas it takes out; the start-up
// reload (`data/reload.ts`) drops those of any Pessoa the store no longer
// has, so a database built from an older filmes-dados cannot bring her back.

import { Effect } from 'effect'
import type { Connection } from '../sqlite/Sqlite.ts'

const personTables = (db: Connection) =>
  Effect.map(
    db.all(
      `SELECT m.name AS name FROM sqlite_master m, pragma_table_info(m.name) c
       WHERE m.type = 'table' AND c.name = 'pessoa' ORDER BY m.name`,
    ),
    (rows) => rows.map((row) => String(row['name'])),
  )

const marks = (n: number) => Array.from({ length: n }, () => '?').join(', ')

/** Drops every row of the Pessoas. */
export const dropPeopleRows = (db: Connection, slugs: readonly string[]) =>
  Effect.gen(function* () {
    if (slugs.length === 0) return
    for (const table of yield* personTables(db))
      yield* db.run(
        `DELETE FROM "${table}" WHERE pessoa IN (${marks(slugs.length)})`,
        ...slugs,
      )
    const them = marks(slugs.length)
    yield* db.run(
      `DELETE FROM follows WHERE follower IN (${them}) OR followed IN (${them})`,
      ...slugs,
      ...slugs,
    )
    yield* db.run(
      `DELETE FROM hearts WHERE person IN (${them}) OR target IN
       (SELECT 'diary:' || entry FROM watch_notes WHERE person IN (${them})
        UNION SELECT 'list:' || id FROM film_lists WHERE owner IN (${them}))
       OR substr(target, 1, instr(target, '.')) IN (${them})`,
      ...slugs,
      ...slugs,
      ...slugs,
      ...slugs.map((slug) => `seen:${slug}.`),
    )
    yield* db.run(
      `DELETE FROM public_comments WHERE author IN (${them}) OR target IN
       (SELECT 'diary:' || entry FROM watch_notes WHERE person IN (${them})
        UNION SELECT 'list:' || id FROM film_lists WHERE owner IN (${them}))
       OR substr(target, 1, instr(target, '.')) IN (${them})`,
      ...slugs,
      ...slugs,
      ...slugs,
      ...slugs.map((slug) => `seen:${slug}.`),
    )
    yield* db.run(
      `DELETE FROM film_list_items WHERE list IN
       (SELECT id FROM film_lists WHERE owner IN (${them}))`,
      ...slugs,
    )
    yield* db.run(`DELETE FROM film_lists WHERE owner IN (${them})`, ...slugs)
    yield* db.run(`DELETE FROM watch_notes WHERE person IN (${them})`, ...slugs)
    yield* db.run(
      `DELETE FROM hidden_sessions WHERE person IN (${them})`,
      ...slugs,
    )
    yield* db.run(`DELETE FROM favorites WHERE person IN (${them})`, ...slugs)
    yield* db.run(`DELETE FROM pessoas WHERE slug IN (${them})`, ...slugs)
  })

/** Drops every row of a Pessoa the database has (in `pessoas`) and
 * `slugs` lacks. */
export const keepPeopleRows = (db: Connection, slugs: readonly string[]) =>
  Effect.gen(function* () {
    const keep = new Set(slugs)
    const absent = (yield* db.all('SELECT slug FROM pessoas'))
      .map((row) => String(row['slug']))
      .filter((slug) => !keep.has(slug))
    yield* dropPeopleRows(db, absent)
  })
