import type { DatabaseSync, SQLInputValue } from 'node:sqlite'
import { withObserver } from '@filmes/engine/sqlite-observer'

// Wrap each prepared statement once, so repeated executions of cached
// statements count too. Never record parameter values or returned data.
function instrument(
  db: DatabaseSync,
  record: (sql: string, rows: number, explain: () => string[]) => void,
) {
  const prepare = db.prepare.bind(db)
  db.prepare = (sql) => {
    const statement = prepare(sql)
    for (const method of ['get', 'all', 'run'] as const) {
      Object.assign(statement, {
        [method]: new Proxy(statement[method], {
          apply(target, receiver, params: SQLInputValue[]) {
            const result: unknown = Reflect.apply(target, receiver, params)
            const rows = Array.isArray(result)
              ? result.length
              : Number(method === 'get' && result !== undefined)
            record(sql, rows, () =>
              prepare('EXPLAIN QUERY PLAN ' + sql)
                .all(...params)
                .map((row) => String(row['detail'])),
            )
            return result
          },
        }),
      })
    }
    return statement
  }
}

export async function measureQueries(
  warm: () => Promise<unknown>,
  run: () => Promise<unknown>,
  checkPlan: (sql: string, explain: () => string[]) => void = () => {},
) {
  const counts = {
    filmesQueries: 0,
    rowsReturned: 0,
    usersOpens: 0,
    usersQueries: 0,
    gitForks: 0,
  }
  let warmed = false
  await withObserver(
    {
      gitFork() {
        counts.gitForks++
      },
      opened(name, db) {
        if (name === 'users') {
          counts.usersOpens++
          instrument(db, () => {
            counts.usersQueries++
          })
        }
        if (name === 'filmes')
          instrument(db, (sql, rows, explain) => {
            if (warmed) checkPlan(sql, explain)
            counts.filmesQueries++
            counts.rowsReturned += rows
          })
      },
    },
    async () => {
      await warm()
      if (counts.usersOpens > 1)
        throw new Error(
          `Expected at most one cold users open, got ${counts.usersOpens}`,
        )
      counts.usersOpens = 0
      counts.usersQueries = 0
      counts.filmesQueries = 0
      counts.rowsReturned = 0
      warmed = true
      await run()
    },
  )
  return counts
}
