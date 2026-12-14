import { Effect } from 'effect'
import type { Connection } from '../sqlite/Sqlite.ts'

// The loaders replace these tables in full. The others also contain facts
// outside a loader's remit, so seed their working copies from the snapshot.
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
export const stageReload = (db: Connection) =>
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
