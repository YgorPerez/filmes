import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { Effect } from 'effect'
import { readAccounts, writeAccounts } from '../data/DataStore.ts'
import { engineError, Today } from '../runtime/EngineError.ts'
import { Owner, ownSignIn } from '../runtime/Run.ts'
import { type Household, readHouseholdFile } from './Household.ts'
import {
  approvedByCode,
  requester,
  visible,
  visibleSettings,
} from './households.ts'
import { type Sealed, seal, sealedOf, sealingKey, unseal } from './sealed.ts'

// The Acesso compartilhado, as it is kept (#2135, #3205). Sign-in uses the
// hash in the Casa's document (`household_login`), as always. Next to it,
// users.sqlite keeps the identifier and the password sealed like the debrid
// key, for a Dono member to see again. Each is shown only while it is the
// login's own: the identifier by its hash, the password by the login's salt
// (`revision`, new on every save) and then by the hash itself. A login saved
// before that, or without the sealing key, still signs in and shows nothing.

/** Whether the Casa has a shared access; never the password. */
export interface HouseholdAccessStatus {
  /** Absent for a login set before #2135. */
  readonly identifier?: string
  /** `YYYY-MM-DD`; absent when nothing says when it was set. */
  readonly configuredOn?: string
  /** The password can be shown (`readHouseholdPassword`); absent for one
   * saved before #3205, which has to be saved again. */
  readonly password?: true
  /** `YYYY-MM-DD`, the first day its Link da Casa no longer works; absent without one. */
  readonly linkUntil?: string
}

/** The SHA-256 of a token, in hex: how the Casa keeps what it never
 * shows back (its TVs' tokens, its sign-in identifier). */
export const digest = (token: string) =>
  createHash('sha256').update(token).digest('hex')

/** The hash of the identifier, as `household_login` keeps it. */
export const identifierHash = (value: string) =>
  digest(value.trim().toLowerCase())

export const loginDenied = () =>
  engineError('invalid_usage', 'Confira o identificador e a senha da Casa.')

export const newSalt = () => randomBytes(16).toString('hex')

export const derive = (password: string, salt: string) =>
  Effect.promise(
    () =>
      new Promise<Buffer>((resolve, reject) => {
        scrypt(
          password,
          salt,
          32,
          { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 },
          (error, key) => (error ? reject(error) : resolve(key)),
        )
      }),
  )

/** The login in the Casa's document; its salt is the revision of what was
 * given with it. */
export const login = (h: Household) => {
  const saved = h.rest.get('household_login')
  if (typeof saved !== 'string') return null
  const [identifier, salt, hash] = saved.split('.')
  return identifier && salt && hash && /^[a-f0-9]{64}$/.test(hash)
    ? { identifier, salt, hash }
    : null
}

/** The Casa and its login, to a Dono member on her own Conta: not to a
 * device she approved by code, nor to a run with no Dono. */
export const inPerson = Effect.fnUntraced(function* (household: string) {
  yield* ownSignIn
  if (!(yield* Owner) || (yield* approvedByCode))
    return yield* engineError(
      'invalid_usage',
      'só um Dono da Casa, na própria Conta, vê a senha e o link dela',
      'not_owner',
    )
  const h = yield* visible(household, yield* requester)
  const saved = login(h)
  if (saved === null) return yield* loginDenied()
  return saved
})

/** Keeps the login just saved, sealed when the key is there, and ends the
 * link given with the one before. A newer save that got here first wins. */
export const keepAccess = Effect.fnUntraced(function* (
  household: string,
  given: { identifier: string; password: string; revision: string },
) {
  const key = yield* Effect.option(sealingKey('guardar o acesso da Casa'))
  const sealed = (clear: string) =>
    key._tag === 'Some' ? seal(key.value, clear) : null
  const configuredOn = yield* (yield* Today).date
  let current: string | undefined
  yield* writeAccounts(
    (db) => {
      if (current !== given.revision) return
      keepIdentifier(
        db,
        household,
        configuredOn,
        sealed(given.identifier.trim()),
      )
      db.prepare('DELETE FROM household_links WHERE household = ?').run(
        household,
      )
      db.prepare('DELETE FROM household_passwords WHERE household = ?').run(
        household,
      )
      const password = sealed(given.password)
      if (password)
        db.prepare(
          'INSERT INTO household_passwords (household, revision, nonce, tag, ciphertext) VALUES (?, ?, ?, ?, ?)',
        ).run(
          household,
          given.revision,
          password.nonce,
          password.tag,
          password.ciphertext,
        )
    },
    Effect.tap(readHouseholdFile(household), (h) =>
      Effect.sync(() => {
        current = h === null ? undefined : login(h)?.salt
      }),
    ),
  )
})

const keepIdentifier = (
  db: DatabaseSync,
  household: string,
  configuredOn: string,
  sealed: Sealed | null,
) =>
  db
    .prepare(
      `INSERT INTO household_access (household, configured_on, nonce, tag, ciphertext)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (household) DO UPDATE SET
         configured_on = excluded.configured_on,
         nonce = excluded.nonce,
         tag = excluded.tag,
         ciphertext = excluded.ciphertext`,
    )
    .run(
      household,
      configuredOn,
      sealed?.nonce ?? null,
      sealed?.tag ?? null,
      sealed?.ciphertext ?? null,
    )

/** What users.sqlite keeps of the Casa's login. */
const rows = (household: string, revision: string, today: string) =>
  readAccounts((db) => ({
    access: db
      .prepare(
        'SELECT configured_on, nonce, tag, ciphertext FROM household_access WHERE household = ?',
      )
      .get(household),
    password: passwordRow(db, household, revision),
    link: db
      .prepare(
        'SELECT expires_on FROM household_links WHERE household = ? AND revision = ? AND expires_on > ?',
      )
      .get(household, revision, today),
  }))

const passwordRow = (db: DatabaseSync, household: string, revision: string) =>
  db
    .prepare(
      'SELECT nonce, tag, ciphertext FROM household_passwords WHERE household = ? AND revision = ?',
    )
    .get(household, revision)

export const readHouseholdAccess = Effect.fnUntraced(function* (input: {
  readonly household: string
}) {
  const h = yield* visibleSettings(input.household, yield* requester)
  const saved = login(h)
  if (saved === null) return null
  const today = yield* (yield* Today).date
  const found = yield* rows(input.household, saved.salt, today)
  const key = yield* Effect.option(sealingKey('ler o acesso da Casa'))
  const open = (row: Record<string, unknown> | undefined) =>
    key._tag === 'Some' ? opened(key.value, row) : undefined
  return {
    ...identifierStatus(found.access, open(found.access), saved.identifier),
    ...(open(found.password) !== undefined && { password: true as const }),
    ...(found.link && { linkUntil: String(found.link['expires_on']) }),
  } satisfies HouseholdAccessStatus
})

/** The identifier and its date. Another identifier than the hash's: the
 * Casa's document came from elsewhere (a restore), so neither is its own. */
function identifierStatus(
  row: Record<string, unknown> | undefined,
  identifier: string | undefined,
  hash: string,
): HouseholdAccessStatus {
  if (row === undefined) return {}
  const configuredOn = String(row['configured_on'])
  if (identifier === undefined) return { configuredOn }
  return identifierHash(identifier) === hash ? { identifier, configuredOn } : {}
}

/** The clear identifier and password, to a Dono member in person, once the
 * password proves to be the one that signs in. */
export const readHouseholdPassword = Effect.fnUntraced(function* (input: {
  readonly household: string
}) {
  const saved = yield* inPerson(input.household)
  const { identifier } = (yield* readHouseholdAccess(input)) ?? {}
  const key = yield* sealingKey('ler a senha da Casa')
  const password = opened(
    key,
    yield* readAccounts((db) => passwordRow(db, input.household, saved.salt)),
  )
  if (
    password === undefined ||
    !timingSafeEqual(
      yield* derive(password, saved.salt),
      Buffer.from(saved.hash, 'hex'),
    )
  )
    return yield* engineError(
      'invalid_usage',
      'a senha da Casa precisa ser salva de novo para aparecer',
    )
  return { ...(identifier !== undefined && { identifier }), password }
})

/** The clear text of a sealed row; undefined without one, or when it no
 * longer opens (the key changed). */
export const opened = (
  key: Buffer,
  row: Record<string, unknown> | undefined,
) => {
  if (row === undefined || row['ciphertext'] === null) return undefined
  try {
    return unseal(key, sealedOf(row))
  } catch {
    return undefined
  }
}
