// Independent reads in one Effect.all can share a statement. UNION ALL
// keeps each ordered subquery separate. Pad to the widest row rather than
// encoding values as JSON (notably, preserve SQLite numbers and nulls).
import { Effect, Exit, Request, RequestResolver } from 'effect'
import type { SQLInputValue } from 'node:sqlite'
import {
  offsetParameters,
  type Connection,
  type Row,
  type SqliteError,
} from './Sqlite.ts'

interface Select extends Request.Request<readonly Row[], SqliteError> {
  readonly sql: string
  readonly params: readonly SQLInputValue[]
}
const select = Request.of<Select>()

const execute = (db: Connection, entries: readonly Request.Entry<Select>[]) =>
  Effect.gen(function* () {
    const columns = yield* Effect.forEach(entries, (e) =>
      db.columns(e.request.sql),
    )
    const width = Math.max(...columns.map((c) => c.length))
    const params: SQLInputValue[] = []
    const parts = entries.map(({ request }, i) => {
      const sql = offsetParameters(request.sql, params.length)
      params.push(...request.params)
      const padding = ', NULL'.repeat(width - columns[i]!.length)
      return `SELECT ${i}, q.*${padding} FROM (
${sql}
) q`
    })
    // Fixed aliases keep duplicate column names and padding from collapsing
    // when node:sqlite builds the row object.
    const fields = Array.from({ length: width }, (_, i) => 'c' + String(i))
    const sql = `WITH batch(batch_index,${fields.join(',')}) AS (${parts.join(' UNION ALL ')}) SELECT * FROM batch`
    const groups = entries.map((): Row[] => [])
    for (const row of yield* db.all(sql, ...params)) {
      const i = Number(row['batch_index'])
      const result: Record<string, Row[string]> = {}
      for (const [j, name] of columns[i]!.entries())
        result[name] = row[fields[j]!]!
      groups[i]!.push(result)
    }
    entries.forEach((e, i) => e.completeUnsafe(Exit.succeed(groups[i]!)))
  })

/** For a single read-only operation, over a single connection. */
export function batchReads(db: Connection, separate?: string): Connection {
  const resolver = RequestResolver.make<Select>((entries) => {
    const [first] = entries
    if (entries.length === 1)
      return Effect.map(
        db.all(first.request.sql, ...first.request.params),
        (rows) => first.completeUnsafe(Exit.succeed(rows)),
      )
    return execute(db, entries)
  })
  // Reuse identical reads without copying a candidate list into a cache key.
  const cached = new Map<
    string,
    Array<{
      params: readonly SQLInputValue[]
      read: Effect.Effect<readonly Row[], SqliteError>
    }>
  >()
  const all: Connection['all'] = (sql, ...params) =>
    Effect.gen(function* () {
      if (sql === separate) return yield* db.all(sql, ...params)
      const reads = cached.get(sql) ?? []
      const hit = reads.find(
        (entry) =>
          entry.params.length === params.length &&
          entry.params.every((p, i) => p === params[i]),
      )
      if (hit) return yield* hit.read
      const read = yield* Effect.cached(
        Effect.request(select({ sql, params }), resolver),
      )
      reads.push({ params, read })
      cached.set(sql, reads)
      return yield* read
    })
  return {
    ...db,
    all,
    get: (sql, ...params) => Effect.map(all(sql, ...params), (rows) => rows[0]),
  }
}
