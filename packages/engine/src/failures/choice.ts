import type { DatabaseSync } from 'node:sqlite'
import { Effect } from 'effect'
import {
  accountByPerson,
  readAccounts,
  writeAccounts,
} from '../data/DataStore.ts'
import { responsibleAccounts } from '../households/playback-gate.ts'
import { engineError } from '../runtime/EngineError.ts'
import { AccountAccess, accountBehind, Run } from '../runtime/Run.ts'

// What a Conta knows of the Relatórios de falha and decides about them (#2925), on her row of users.sqlite. The
// strip announces the policy that brought them: no automatic report leaves for her before it was on her screen, and
// it stays until she closes it. The switch is hers, so it holds on every device. Contas that accepted that policy
// at sign-up never see the strip (`giveConsent`).

/** `new`: the strip was never on her screen. `shown`: it was, and is there
 * until she closes it. null: nothing to show. */
export type FailureNotice = 'new' | 'shown' | null

export interface FailureReportChoice {
  /** Whether failures are reported on their own. */
  readonly automatic: boolean
  readonly notice: FailureNotice
}

const choiceOf = (
  db: DatabaseSync,
  account: string,
): FailureReportChoice | null => {
  const row = db
    .prepare(
      'SELECT failure_notice_shown_on AS shown, failure_notice_closed_on AS closed, failure_reports_off_on AS off FROM accounts WHERE id = ?',
    )
    .get(account)
  if (row === undefined) return null
  return {
    automatic: row['off'] === null,
    notice:
      row['closed'] !== null ? null : row['shown'] === null ? 'new' : 'shown',
  }
}

/** The strip of an account just read, for the login. */
export const noticeOf = (
  db: DatabaseSync,
  account: { readonly id: string } | null,
): FailureNotice =>
  account === null ? null : (choiceOf(db, account.id)?.notice ?? null)

/** Whether an automatic report may leave now. The login's Conta answers for
 * it; on a Casa's device, every Conta that answers for one of `watchers`,
 * her own or the ones that keep her. Nobody to ask is a yes. */
export const failureReportsLeave = Effect.fnUntraced(function* (
  watchers: readonly string[],
) {
  const access = yield* accountBehind
  return yield* readAccounts((db) =>
    (access === null
      ? watchers.flatMap((person) => responsibleAccounts(db, person))
      : [access.account]
    ).every((account) => {
      const choice = choiceOf(db, account)
      return choice !== null && choice.automatic && choice.notice !== 'new'
    }),
  )
})

/** The own Conta of `person`: only she, on her login, or a Casa's device
 * where she is the profile in use (the edge checked it). */
const ownAccount = Effect.fnUntraced(function* (person: string) {
  const access = yield* AccountAccess
  if (access !== null)
    return access.self === person && access.account ? access.account : null
  return yield* readAccounts((db) => accountByPerson(db, person)?.id ?? null)
})

/** Her choice, for the strip and the switch; null for a profile without a
 * Conta, which has neither. */
export const failureReportChoice = Effect.fnUntraced(function* (
  person: string,
) {
  const account = yield* ownAccount(person)
  if (account === null) return null
  return yield* readAccounts((db) => choiceOf(db, account))
})

/** Records that the strip was shown or closed, or turns the automatic
 * reports on or off, which closes the strip too. Answers how it stands. */
export const setFailureReportChoice = Effect.fnUntraced(function* (input: {
  readonly person: string
  readonly automatic?: boolean | undefined
  readonly notice?: 'shown' | 'closed' | undefined
}) {
  const account = yield* ownAccount(input.person)
  if (account === null)
    return yield* engineError('invalid_usage', 'Este perfil não tem Conta.')
  const { automatic, notice } = input
  const { today } = yield* Run
  return yield* writeAccounts((db) => {
    if (automatic !== undefined || notice !== undefined)
      db.prepare(
        `UPDATE accounts SET
           failure_notice_shown_on = coalesce(failure_notice_shown_on, ?1),
           failure_notice_closed_on = CASE WHEN ?2 THEN coalesce(failure_notice_closed_on, ?1) ELSE failure_notice_closed_on END,
           failure_reports_off_on = CASE ?3 WHEN 'on' THEN NULL WHEN 'off' THEN coalesce(failure_reports_off_on, ?1) ELSE failure_reports_off_on END
         WHERE id = ?4`,
      ).run(
        today,
        automatic !== undefined || notice === 'closed' ? 1 : 0,
        automatic === undefined ? '' : automatic ? 'on' : 'off',
        account,
      )
    return choiceOf(db, account)
  })
})
