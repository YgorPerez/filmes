import type { SQLOutputValue } from 'node:sqlite'
import { Clock, Effect } from 'effect'
import { titleAndYear } from '../catalog/search.ts'
import {
  accountById,
  accountByPerson,
  existingUsers,
  readAccounts,
} from '../data/DataStore.ts'
import { groupLimit } from '../households/child-limit.ts'
import { requireAdmin } from '../households/playback-gate.ts'
import { readPersonBySlug } from '../people/people.ts'
import { engineError } from '../runtime/EngineError.ts'
import { AccountAccess, Run } from '../runtime/Run.ts'
import { text } from '../sqlite/row.ts'
import { Sqlite } from '../sqlite/Sqlite.ts'
import { failureReportOf, type FailureReport } from './fields.ts'
import { withReports } from './store.ts'

// The Relatórios de falha (#2923): kept as they come, read by an admin in Operações.

/** The Conta a report is hers: the one that asks, else the own Conta of the
 * first of `watchers`. None when a child watched, which looks the same as
 * someone without a Conta: nothing kept says that a child did. */
const reporterOf = Effect.fnUntraced(function* (watchers: readonly string[]) {
  // A slug that is nobody's says nothing of who watched: no name either.
  const child = yield* groupLimit(watchers).pipe(
    Effect.catchTag('EngineError', () => Effect.succeed('unknown' as const)),
  )
  if (child !== null) return null
  const access = yield* AccountAccess
  if (access !== null) return access.account
  const [first] = watchers
  if (first === undefined || !(yield* existingUsers)) return null
  return yield* readAccounts((db) => accountByPerson(db, first)?.id ?? null)
})

/** Keeps what `report` may say (`failureReportOf`). `watchers` are the
 * Pessoas who were watching, already checked by the edge; none for someone it
 * does not know. */
export const keepFailureReport = Effect.fnUntraced(function* (input: {
  readonly watchers: readonly string[]
  readonly report: unknown
}) {
  const report = failureReportOf(input.report)
  if (report === undefined)
    return yield* engineError('invalid_usage', 'relatório de falha inválido')
  const account = yield* reporterOf(input.watchers)
  const { today } = yield* Run
  const at = new Date(yield* Clock.currentTimeMillis).toISOString()
  return yield* withReports(today, (db) => ({
    id: Number(
      db
        .prepare(
          'INSERT INTO reports (day, at, account, report) VALUES (?, ?, ?, ?)',
        )
        .run(today, at, account, JSON.stringify(report)).lastInsertRowid,
    ),
  }))
})

/** The reports of a Conta, oldest first, as "Baixar meus dados" gives
 * them (#2925): everything kept about each. */
export const reportsOf = Effect.fnUntraced(function* (account: string) {
  const { today } = yield* Run
  const rows = yield* withReports(today, (db) =>
    db
      .prepare('SELECT * FROM reports WHERE account = ? ORDER BY id')
      .all(account),
  )
  return rows.map((row) => ({
    id: Number(row['id']),
    at: text(row, 'at'),
    report: JSON.parse(text(row, 'report')) as FailureReport,
  }))
})

/** Deletes the reports of a Conta that is going, bytes and all (#2925). */
export const forgetReports = Effect.fnUntraced(function* (account: string) {
  const { today } = yield* Run
  yield* withReports(today, (db) => {
    db.prepare('DELETE FROM reports WHERE account = ?').run(account)
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
  })
})

/** A Relatório de falha as an admin reads it. */
export interface KeptReport {
  /** Its number, never used again. */
  readonly id: number
  /** The instant it came, in UTC. */
  readonly at: string
  /** The name of the Conta's Pessoa; null for someone without a Conta. */
  readonly account: string | null
  readonly title: {
    readonly title: string
    readonly year: number | null
  } | null
  readonly report: FailureReport
}

const accountName = Effect.fnUntraced(function* (id: string) {
  const account = yield* readAccounts((db) => accountById(db, id))
  return account && (yield* readPersonBySlug(account.person)).name
})

const read = Effect.fnUntraced(function* (
  row: Readonly<Record<string, SQLOutputValue>>,
) {
  const report = JSON.parse(text(row, 'report')) as FailureReport
  const account = row['account']
  const { film } = report
  const sqlite = yield* Sqlite
  const kept: KeptReport = {
    id: Number(row['id']),
    at: text(row, 'at'),
    account: typeof account === 'string' ? yield* accountName(account) : null,
    title:
      (film && (yield* sqlite.read((db) => titleAndYear(db, film)))) || null,
    report,
  }
  return kept
})

const admin = requireAdmin('só um admin lê os relatórios de falha')

/** The newest reports, for an admin. */
export const failureReports = Effect.gen(function* () {
  yield* admin
  const { today } = yield* Run
  const rows = yield* withReports(today, (db) =>
    db.prepare('SELECT * FROM reports ORDER BY id DESC LIMIT 50').all(),
  )
  return yield* Effect.forEach(rows, read)
})

/** One report by its number, for an admin; null once it is deleted. */
export const failureReport = Effect.fnUntraced(function* (id: number) {
  yield* admin
  const { today } = yield* Run
  const row = yield* withReports(today, (db) =>
    db.prepare('SELECT * FROM reports WHERE id = ?').get(id),
  )
  return row === undefined ? null : yield* read(row)
})
