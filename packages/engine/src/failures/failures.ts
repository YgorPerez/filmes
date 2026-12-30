import type { DatabaseSync, SQLOutputValue } from 'node:sqlite'
import { Effect } from 'effect'
import { engineError } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import { isVersion } from './fields.ts'
import {
  FAILURE_STATES,
  type FailureNews,
  type FailureSignature,
  type FailureState,
} from './join.ts'
import { admin, readReport, type KeptReport } from './reports.ts'
import { withReports } from './store.ts'
import { FAILURE_LACKS, type FailureLack } from './words.ts'

// The Falhas (#2927) as an admin reads them, and the state she gives each.

/** A Falha: what failed, how much, and where it stands. */
export interface Failure extends FailureSignature {
  readonly id: number
  readonly state: FailureState
  /** The version of its last fix, kept when it comes back. */
  readonly fixedIn: string | null
  /** What stopped it from being repeated, or who it waits for. */
  readonly lacking: readonly FailureLack[]
  /** Every time it failed, also the ones whose report was not kept or is
   * gone. */
  readonly count: number
  /** Contas among the reports still kept: 30 days. */
  readonly accounts: number
  /** The server itself or a Conta reported it, once at least, and it stays
   * so after the reports are gone. False with nameless reports only: a
   * visitor's, or a child's, which looks the same. */
  readonly vouched: boolean
  readonly firstVersion: string | null
  readonly lastVersion: string | null
  readonly firstOn: string
  readonly lastOn: string
}

const FAILURES = `
  SELECT id, signature, state, fixed_in AS fixedIn, lacking, count,
    (SELECT COUNT(DISTINCT account) FROM reports WHERE failure = failures.id) AS accounts,
    first_version AS firstVersion, last_version AS lastVersion,
    first_on AS firstOn, last_on AS lastOn, vouched
  FROM failures`

const failureOf = ({
  signature,
  lacking,
  vouched,
  ...row
}: Record<string, SQLOutputValue>): Failure => ({
  ...(JSON.parse(String(signature)) as FailureSignature),
  ...(row as unknown as Omit<
    Failure,
    keyof FailureSignature | 'lacking' | 'vouched'
  >),
  vouched: vouched === 1,
  lacking:
    lacking === null ? [] : (JSON.parse(String(lacking)) as FailureLack[]),
})

const failureById = (db: DatabaseSync, id: number) => {
  const row = db.prepare(`${FAILURES} WHERE id = ?`).get(id)
  return row === undefined ? null : failureOf(row)
}

/** The Falhas, for an admin: the ones waiting for someone first, a test's
 * after the real ones, and among them the ones that reached more Contas. */
export const failures = Effect.gen(function* () {
  yield* admin
  const { today } = yield* Run
  const rows = yield* withReports(today, (db) =>
    db
      .prepare(
        `${FAILURES} ORDER BY state IN ('new', 'returned', 'investigating') DESC,
           signature ->> 'test' IS NOT NULL, accounts DESC, last_on DESC, id DESC LIMIT 100`,
      )
      .all(),
  )
  return rows.map(failureOf)
})

/** One Falha with its newest reports, for an admin; null when there is none
 * by that number. */
export const failure = Effect.fnUntraced(function* (id: number) {
  yield* admin
  const { today } = yield* Run
  const { found, rows } = yield* withReports(today, (db) => ({
    found: failureById(db, id),
    rows: db
      .prepare(
        'SELECT * FROM reports WHERE failure = ? ORDER BY id DESC LIMIT 50',
      )
      .all(id),
  }))
  if (found === null) return null
  const reports: readonly KeptReport[] = yield* Effect.forEach(rows, readReport)
  return { ...found, reports }
})

const SETTABLE: readonly FailureState[] = FAILURE_STATES.filter(
  (state) => state !== 'returned',
)

/** What an admin may say of a Falha; `fixed` says in which version. */
export type FailureChange = { readonly lacking?: readonly FailureLack[] } & (
  | { readonly state: 'fixed'; readonly version: string }
  | { readonly state: Exclude<FailureState, 'fixed' | 'returned'> }
)

/** Sets the state of a Falha, for an admin; the Falha as it is now. */
export const setFailureState = Effect.fnUntraced(function* (
  id: number,
  change: FailureChange,
) {
  yield* admin
  const state: FailureState = change.state
  if (!SETTABLE.includes(state))
    return yield* engineError('invalid_usage', `estado inválido: '${state}'`)
  const version = change.state === 'fixed' ? change.version : null
  if (version !== null && !isVersion(version))
    return yield* engineError('invalid_usage', `versão inválida: '${version}'`)
  const { lacking = [] } = change
  if (!lacking.every((word) => FAILURE_LACKS.includes(word)))
    return yield* engineError('invalid_usage', 'falta inválida')
  const { today } = yield* Run
  const now = yield* withReports(today, (db) => {
    db.prepare(
      'UPDATE failures SET state = ?, fixed_in = COALESCE(?, fixed_in), lacking = ? WHERE id = ?',
    ).run(
      state,
      version,
      lacking.length > 0 ? JSON.stringify(lacking) : null,
      id,
    )
    return failureById(db, id)
  })
  return now ?? (yield* engineError('not_found', `não há Falha ${id}`))
})

/** What the admins are told of a Falha as it is now (`sendFailureNews`). */
export const failureNews = ({
  id,
  lastVersion,
  client,
  operation,
  code,
  engine,
  button,
  route,
  state,
  fixedIn,
  lacking,
}: Failure): FailureNews => ({
  client,
  operation,
  code,
  engine,
  button,
  route,
  failure: id,
  state,
  version: lastVersion,
  fixedIn,
  lacking,
})
