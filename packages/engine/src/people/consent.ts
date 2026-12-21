import { Effect } from 'effect'
import type { DatabaseSync } from 'node:sqlite'
import { readAccounts, writeAccounts } from '../data/DataStore.ts'
import { engineError } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import { readPersonBySlug } from './people.ts'

// The sign-up step (#2534, map #2531): before the app is hers, a Conta
// declares she is 18 or older and accepts the Termos de Uso and the Política
// de Privacidade in force. users.sqlite keeps the day of each and the version
// she accepted. A Conta that lacks one is no one at login (`accountLogin`)
// until she gives it. A new version of the Termos asks again.

/** The version of the Termos (`/termos`, `/privacidade`) in force. #2533
 * moves it next to the texts. */
export const TERMS_VERSION = 1

/** What the step asks, in its order on the page: one entry per required
 * choice. */
export type ConsentStep = 'adult' | 'terms'

export interface AccountConsent {
  /** Her own Pessoa. */
  readonly person: string
  readonly name: string
  /** What she still has to give; empty when the app is hers. */
  readonly missing: readonly ConsentStep[]
  /** The day she declared she is 18 or older. */
  readonly adultOn: string | null
  /** The version of the Termos she accepted last, and the day. */
  readonly terms: { readonly version: number; readonly on: string } | null
}

interface ConsentRow {
  readonly person: string
  readonly adultOn: string | null
  readonly terms: AccountConsent['terms']
}

const consentRow = (db: DatabaseSync, account: string): ConsentRow | null => {
  const row = db
    .prepare(
      'SELECT person, adult_on, terms_version, terms_on FROM accounts WHERE id = ?',
    )
    .get(account)
  if (row === undefined) return null
  const version = row['terms_version']
  return {
    person: String(row['person']),
    adultOn: typeof row['adult_on'] === 'string' ? row['adult_on'] : null,
    terms:
      typeof version === 'number' && typeof row['terms_on'] === 'string'
        ? { version, on: row['terms_on'] }
        : null,
  }
}

const missingOf = (row: ConsentRow): ConsentStep[] => [
  ...(row.adultOn === null ? (['adult'] as const) : []),
  ...(row.terms === null || row.terms.version < TERMS_VERSION
    ? (['terms'] as const)
    : []),
]

/** What the account still has to give before it logs in; null for an
 * account that is not there. Read inside `accountLogin`'s connection. */
export const consentMissing = (db: DatabaseSync, account: string) => {
  const row = consentRow(db, account)
  return row === null ? null : missingOf(row)
}

/** The step of an account, for its page; null for one that is not there. */
export const accountConsent = (account: string) =>
  Effect.gen(function* () {
    const row = yield* readAccounts((db) => consentRow(db, account))
    if (row === null) return null
    const person = yield* readPersonBySlug(row.person).pipe(
      Effect.orElseSucceed(() => null),
    )
    return {
      person: row.person,
      name: person?.name ?? row.person,
      missing: missingOf(row),
      adultOn: row.adultOn,
      terms: row.terms,
    } satisfies AccountConsent
  })

export interface GiveConsentInput {
  readonly account: string
  /** She declares she is 18 or older. */
  readonly adult: boolean
  /** The version of the Termos the page showed her. */
  readonly terms: number
}

/** Records the step on the account, with today's date. Every choice is
 * required: one missing records nothing. Giving it again keeps the first
 * day of the declaration. */
export const giveConsent = (input: GiveConsentInput) =>
  Effect.gen(function* () {
    if (!input.adult)
      return yield* engineError(
        'invalid_usage',
        'Para usar o Finder, declare que tem 18 anos ou mais.',
        'adult_required',
      )
    if (input.terms !== TERMS_VERSION)
      return yield* engineError(
        'invalid_usage',
        'Aceite os Termos de Uso e a Política de Privacidade em vigor.',
        'terms_required',
      )
    const { today } = yield* Run
    const changed = yield* writeAccounts(
      (db) =>
        db
          .prepare(
            'UPDATE accounts SET adult_on = coalesce(adult_on, ?1), terms_version = ?2, terms_on = ?1 WHERE id = ?3',
          )
          .run(today, TERMS_VERSION, input.account).changes,
    )
    if (changed === 0)
      return yield* engineError('invalid_usage', 'Conta desconhecida.')
  })
