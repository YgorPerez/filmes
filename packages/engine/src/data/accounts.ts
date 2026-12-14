// The accounts repository (#497): the rows of `accounts` and `person_access`
// in users.sqlite, whichever store holds the documents. A read borrows its
// own connection; a write holds `Sqlite`'s write lock and opens users.sqlite
// inside `BEGIN IMMEDIATE`, so it never runs inside a store transaction of
// this process (which would wait on its own lock).

import type { DatabaseSync } from 'node:sqlite'
import { Effect } from 'effect'
import { Environment } from '../runtime/Environment.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import { Sqlite } from '../sqlite/Sqlite.ts'
import { releaseUsers, openUsers, sqliteError } from './users-db.ts'

/** Server only: the e-mail never goes to the browser. */
export interface Account {
  readonly id: string
  readonly googleSub: string
  /** The one Google gave at the last login, in lower case. */
  readonly email: string
  readonly createdOn: string
  /** Her own Pessoa's slug (`self`). */
  readonly person: string
}

export type AccessRole = 'self' | 'keeper'

export interface PersonAccess {
  readonly person: string
  readonly role: AccessRole
}

/** users.sqlite for one use; a SQLite failure is a defect. */
const withUsers = <A>(
  step: (db: DatabaseSync) => A,
): Effect.Effect<A, EngineError, Environment> =>
  Effect.gen(function* () {
    const env = yield* Environment
    const path = yield* env.path('users')
    return yield* Effect.acquireUseRelease(
      openUsers(env.usersPool, path),
      (db) => Effect.try({ try: () => step(db), catch: sqliteError }),
      releaseUsers(env.usersPool),
    ).pipe(Effect.catchTag('SqliteError', Effect.die))
  })

/** Runs `step` in one write transaction of users.sqlite. */
export const writeAccounts = <A>(
  step: (db: DatabaseSync) => A,
): Effect.Effect<A, EngineError, Environment | Sqlite> =>
  Effect.flatMap(Sqlite, (sqlite) =>
    sqlite.exclusive(
      withUsers((db) => {
        db.exec('BEGIN IMMEDIATE')
        const result = step(db)
        db.exec('COMMIT')
        return result
      }),
    ),
  )

/** Reads users.sqlite on a connection of its own. */
export const readAccounts = withUsers

const accountOf = (row: Record<string, unknown> | undefined): Account | null =>
  row === undefined
    ? null
    : {
        id: String(row['id']),
        googleSub: String(row['google_sub']),
        email: String(row['email']),
        createdOn: String(row['created_on']),
        person: String(row['person']),
      }

const SELECT = 'SELECT id, google_sub, email, created_on, person FROM accounts'

export const accountBySub = (db: DatabaseSync, sub: string) =>
  accountOf(db.prepare(`${SELECT} WHERE google_sub = ?`).get(sub))

export const accountById = (db: DatabaseSync, id: string) =>
  accountOf(db.prepare(`${SELECT} WHERE id = ?`).get(id))

export const accountByEmail = (db: DatabaseSync, email: string) =>
  accountOf(db.prepare(`${SELECT} WHERE email = ?`).get(email))

/** The account that is the Pessoa (`self`), if any. */
export const accountByPerson = (db: DatabaseSync, person: string) =>
  accountOf(db.prepare(`${SELECT} WHERE person = ?`).get(person))

/** Whether an account already is the Pessoa, or reserved her slug. */
export const personTaken = (db: DatabaseSync, person: string) =>
  db.prepare('SELECT 1 FROM accounts WHERE person = ?').get(person) !==
  undefined

/** Keeps the e-mail Google gives now, unless another account has it. */
export const updateEmail = (db: DatabaseSync, id: string, email: string) =>
  db
    .prepare(
      'UPDATE accounts SET email = ?1 WHERE id = ?2 AND NOT EXISTS (SELECT 1 FROM accounts WHERE email = ?1 AND id <> ?2)',
    )
    .run(email, id)

/** `beforeSignUp`: the account of a Dono of before sign-up (#815). */
export const insertAccount = (
  db: DatabaseSync,
  account: Account,
  beforeSignUp = false,
) => {
  db.prepare(
    'INSERT INTO accounts (id, google_sub, email, created_on, person, before_sign_up) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(
    account.id,
    account.googleSub,
    account.email,
    account.createdOn,
    account.person,
    beforeSignUp ? 1 : 0,
  )
  grantRole(db, account.id, account.person, 'self')
}

export const grantRole = (
  db: DatabaseSync,
  account: string,
  person: string,
  role: AccessRole,
) =>
  db
    .prepare('INSERT OR IGNORE INTO person_access VALUES (?, ?, ?)')
    .run(person, account, role)

/** Whether no sign-up account has Acesso to the Pessoa: she is of before
 * sign-up, or only Donos of before sign-up look after her (#815). */
export const keptBeforeSignUp = (db: DatabaseSync, person: string) =>
  db
    .prepare(
      'SELECT 1 FROM person_access JOIN accounts ON accounts.id = person_access.account WHERE person_access.person = ? AND accounts.before_sign_up = 0',
    )
    .get(person) === undefined

export const accessOf = (
  db: DatabaseSync,
  account: string,
): ReadonlyArray<PersonAccess> =>
  db
    .prepare(
      'SELECT person, role FROM person_access WHERE account = ? ORDER BY role DESC, person',
    )
    .all(account)
    .map((row) => ({
      person: String(row['person']),
      role: row['role'] === 'self' ? 'self' : 'keeper',
    }))
