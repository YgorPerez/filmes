import { Effect } from 'effect'
import type { DatabaseSync } from 'node:sqlite'
import { readAccounts, writeAccounts } from '../data/DataStore.ts'
import { engineError } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import { savePersonAndSync, writePerson } from './actions.ts'
import { readPersonBySlug, resolvePerson } from './people.ts'
import { profileApproval } from './profile-approval.ts'
import { TERMS } from './terms.ts'

// The sign-up step (#2534, map #2531): before the app is hers, a Conta
// declares she is 18 or older and accepts the Termos de Uso and the Política
// de Privacidade in force. users.sqlite keeps the day of each and the version
// she accepted. A Conta that lacks one is no one at login (`accountLogin`)
// until she gives it. A new version of the Termos asks again. Then she
// chooses a public or a private Perfil (#2535), with nothing chosen for her:
// the one choice sets the Perfil and her Histórico. A Conta of before the
// choice is asked only it.

/** What the step asks, in its order on the page: one entry per required
 * choice. */
export type ConsentStep = 'adult' | 'terms' | 'visibility'

/** The Visibilidade she chose at the step: `public` opens the Perfil and
 * shows her Histórico, `private` closes both. */
export type ProfileChoice = 'public' | 'private'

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
  /** The day she chose a public or a private Perfil. */
  readonly visibilityOn: string | null
}

type ConsentRow = Omit<AccountConsent, 'name' | 'missing'>

const day = (value: unknown) => (typeof value === 'string' ? value : null)

const consentRow = (db: DatabaseSync, account: string): ConsentRow | null => {
  const row = db
    .prepare(
      'SELECT person, adult_on, terms_version, terms_on, visibility_on FROM accounts WHERE id = ?',
    )
    .get(account)
  if (row === undefined) return null
  const version = row['terms_version']
  return {
    person: String(row['person']),
    adultOn: day(row['adult_on']),
    terms:
      typeof version === 'number' && typeof row['terms_on'] === 'string'
        ? { version, on: row['terms_on'] }
        : null,
    visibilityOn: day(row['visibility_on']),
  }
}

const missingOf = (row: ConsentRow): ConsentStep[] => [
  ...(row.adultOn === null ? (['adult'] as const) : []),
  ...(row.terms === null || row.terms.version < TERMS.version
    ? (['terms'] as const)
    : []),
  ...(row.visibilityOn === null ? (['visibility'] as const) : []),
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
      ...row,
      name: person?.name ?? row.person,
      missing: missingOf(row),
    } satisfies AccountConsent
  })

export interface GiveConsentInput {
  readonly account: string
  /** She declares she is 18 or older. */
  readonly adult: boolean
  /** The version of the Termos the page showed her. */
  readonly terms: number
  /** The Visibilidade she chose; null when she chose none. */
  readonly visibility: ProfileChoice | null
}

/** The refusal of the first choice the step still needs and `input` lacks;
 * null when every missing one is there. */
const lacking = (missing: readonly ConsentStep[], input: GiveConsentInput) => {
  if (missing.includes('adult') && !input.adult)
    return engineError(
      'invalid_usage',
      'Para usar o Finder, declare que tem 18 anos ou mais.',
      'adult_required',
    )
  if (missing.includes('terms') && input.terms !== TERMS.version)
    return engineError(
      'invalid_usage',
      'Aceite os Termos de Uso e a Política de Privacidade em vigor.',
      'terms_required',
    )
  if (missing.includes('visibility') && input.visibility === null)
    return engineError(
      'invalid_usage',
      'Escolha se o seu Perfil é público ou privado.',
      'visibility_required',
    )
  return null
}

/** Opens or closes her Perfil and her Histórico together, as she chose. */
const chooseVisibility = (person: string, choice: ProfileChoice) => {
  const open = choice === 'public'
  return writePerson(
    {},
    `pessoa perfil ${person}: ${open ? 'público' : 'privado'} no aceite`,
    (db) =>
      Effect.gen(function* () {
        const found = yield* resolvePerson(person)
        yield* yield* profileApproval
        yield* savePersonAndSync(db, {
          ...found,
          profile: { ...found.profile, public: open, showHistory: open },
        })
      }),
  )
}

/** Records the step on the account, with today's date. Every choice it
 * still needs is required: one missing records nothing. An answer it no
 * longer needs is kept as given (the age's first day stays). */
export const giveConsent = (input: GiveConsentInput) =>
  Effect.gen(function* () {
    const row = yield* readAccounts((db) => consentRow(db, input.account))
    if (row === null)
      return yield* engineError('invalid_usage', 'Conta desconhecida.')
    const missing = missingOf(row)
    const refusal = lacking(missing, input)
    if (refusal !== null) return yield* refusal
    if (input.visibility !== null)
      yield* chooseVisibility(row.person, input.visibility)
    const { today } = yield* Run
    yield* writeAccounts((db) =>
      db
        .prepare(
          `UPDATE accounts SET
             adult_on = CASE WHEN ?2 THEN coalesce(adult_on, ?1) ELSE adult_on END,
             terms_version = CASE WHEN ?3 THEN ?4 ELSE terms_version END,
             terms_on = CASE WHEN ?3 THEN ?1 ELSE terms_on END,
             visibility_on = CASE WHEN ?5 THEN ?1 ELSE visibility_on END,
             failure_notice_shown_on = CASE WHEN ?7 THEN coalesce(failure_notice_shown_on, ?1) ELSE failure_notice_shown_on END,
             failure_notice_closed_on = CASE WHEN ?7 THEN coalesce(failure_notice_closed_on, ?1) ELSE failure_notice_closed_on END
           WHERE id = ?6`,
        )
        .run(
          today,
          input.adult ? 1 : 0,
          input.terms === TERMS.version ? 1 : 0,
          TERMS.version,
          input.visibility === null ? 0 : 1,
          input.account,
          // The policy she accepts now says it: no strip about it (#2925).
          missing.includes('terms') ? 1 : 0,
        ),
    )
  })
