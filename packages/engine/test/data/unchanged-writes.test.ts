import { DatabaseSync } from 'node:sqlite'
import { Effect } from 'effect'
import { expect, test } from 'vite-plus/test'
import { DataStore, ENGINE_AUTHOR } from '../../src/index.ts'
import { useFixture } from '../fixture.ts'
import { engineOf, valueOf } from '../sessions/prepare-support.ts'

// A write that says it may change nothing (`mayChangeNothing`, #4543): SQLite compares the rows it left.

test('one that names no document drops every kept result, unless nothing changed', async () => {
  const engine = engineOf(useFixture())
  const silent = (options: { mayChangeNothing?: true }, sql: string) =>
    engine.run(
      Effect.flatMap(DataStore, (store) =>
        store.transaction(
          { author: ENGINE_AUTHOR, message: 'silent', ...options },
          (db) => db.run(sql),
        ),
      ),
    )
  const nothing = "DELETE FROM ja_visto WHERE pessoa = 'ninguém'"
  const versions = [valueOf(await engine.version())]
  for (const [options, sql] of [
    [{}, nothing],
    [{ mayChangeNothing: true }, 'UPDATE notas SET nota = 5.5 - nota'],
    [{ mayChangeNothing: true }, nothing],
  ] as const) {
    valueOf(await silent(options, sql))
    versions.push(valueOf(await engine.version()))
  }

  const [start, unwatched, changed, same] = versions
  expect(unwatched).not.toBe(start)
  expect(changed).not.toBe(unwatched)
  expect(same).toBe(changed)
})

test('every table with a Fato or what is of a Pessoa has a primary key, or a write to it would pass for one that changed nothing', () => {
  const db = new DatabaseSync(useFixture().database, { readOnly: true })
  try {
    const tables = db
      .prepare(
        `SELECT t.name, max(c.pk) > 0 AS keyed
         FROM sqlite_schema t, pragma_table_info(t.name) c
         WHERE t.type = 'table' GROUP BY t.name
         HAVING max(c.name IN ('fato_id', 'pessoa', 'person', 'slug'))`,
      )
      .all()

    // What a Trakt read writes is among them.
    expect(tables.map(({ name }) => name)).toEqual(
      expect.arrayContaining(['ja_visto', 'notas', 'watchlist']),
    )
    expect(tables.filter(({ keyed }) => !keyed)).toEqual([])
  } finally {
    db.close()
  }
})
