import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'node:crypto'
import { Effect, Redacted } from 'effect'
import { readAccounts, writeAccounts } from '../data/DataStore.ts'
import {
  Environment as RuntimeEnvironment,
  engineError,
  Today,
} from '../runtime/EngineError.ts'
import { requester, visible } from './households.ts'

// The Casa's OpenSubtitles.com login (#1956, map #1932): the app's API key
// plus this account lifts the download quota from the anonymous one to the
// account's. Kept like the debrid key (#1812): encrypted with
// FILMES_DEBRID_CHAVE in users.sqlite, outside the documents, so "Baixar meus
// dados" never carries it; only the user name and the date are read back.

export interface HouseholdOpenSubtitlesStatus {
  readonly username: string
  readonly configuredOn: string
}

const LIMIT = 256

const encryptionKey = Effect.gen(function* () {
  const env = yield* RuntimeEnvironment
  if (env.debridKey === undefined)
    return yield* engineError(
      'invalid_usage',
      'não foi possível guardar o login do OpenSubtitles: FILMES_DEBRID_CHAVE não configurada',
    )
  return createHash('sha256').update(Redacted.value(env.debridKey)).digest()
})

type Row = {
  username: string
  configuredOn: string
  nonce: string
  tag: string
  ciphertext: string
}

const rowOf = (household: string) =>
  readAccounts((db): Row | null => {
    const row = db
      .prepare(
        'SELECT username, configured_on, nonce, tag, ciphertext FROM household_opensubtitles WHERE household = ?',
      )
      .get(household)
    return row === undefined
      ? null
      : {
          username: String(row['username']),
          configuredOn: String(row['configured_on']),
          nonce: String(row['nonce']),
          tag: String(row['tag']),
          ciphertext: String(row['ciphertext']),
        }
  })

/** The linked account's user name and date; the password is never read
 * back. Null when the Casa uses the app's anonymous quota. */
export const readHouseholdOpenSubtitles = Effect.fnUntraced(function* (input: {
  readonly household: string
}) {
  const dono = yield* requester
  yield* visible(input.household, dono)
  const row = yield* rowOf(input.household)
  return row === null
    ? null
    : { username: row.username, configuredOn: row.configuredOn }
})

/** Links (or replaces) the Casa's account. The caller checked it against
 * OpenSubtitles first. */
export const setHouseholdOpenSubtitles = Effect.fnUntraced(function* (input: {
  readonly household: string
  readonly username: string
  readonly password: string
}) {
  const dono = yield* requester
  yield* visible(input.household, dono)
  const username = input.username.trim()
  if (
    username.length === 0 ||
    username.length > LIMIT ||
    input.password.length === 0 ||
    input.password.length > LIMIT
  )
    return yield* engineError(
      'invalid_usage',
      'o login do OpenSubtitles é inválido',
      'opensubtitles_login',
    )
  const key = yield* encryptionKey
  const configuredOn = yield* (yield* Today).date
  const nonce = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, nonce)
  const ciphertext = Buffer.concat([
    cipher.update(input.password, 'utf8'),
    cipher.final(),
  ])
  yield* writeAccounts(
    (db) => {
      db.prepare(
        `INSERT INTO household_opensubtitles (household, username, configured_on, nonce, tag, ciphertext)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (household) DO UPDATE SET
           username = excluded.username,
           configured_on = excluded.configured_on,
           nonce = excluded.nonce,
           tag = excluded.tag,
           ciphertext = excluded.ciphertext`,
      ).run(
        input.household,
        username,
        configuredOn,
        nonce.toString('base64url'),
        cipher.getAuthTag().toString('base64url'),
        ciphertext.toString('base64url'),
      )
    },
    visible(input.household, dono),
  )
  return { username, configuredOn }
})

/** Unlinks the account: the Casa goes back to the anonymous quota. */
export const removeHouseholdOpenSubtitles = Effect.fnUntraced(
  function* (input: { readonly household: string }) {
    const dono = yield* requester
    yield* writeAccounts(
      (db) => {
        db.prepare(
          'DELETE FROM household_opensubtitles WHERE household = ?',
        ).run(input.household)
      },
      visible(input.household, dono),
    )
  },
)

/** The clear login, for a caller that already proved its right to play for
 * the Casa (the subtitle lookup after `allowedPlayback`). Null without one,
 * or when it no longer opens (the key changed): the anonymous quota then. */
export const openSubtitlesLoginOf = Effect.fnUntraced(function* (
  household: string,
) {
  const row = yield* rowOf(household)
  if (row === null) return null
  const env = yield* RuntimeEnvironment
  if (env.debridKey === undefined) return null
  const key = createHash('sha256')
    .update(Redacted.value(env.debridKey))
    .digest()
  const password = yield* Effect.try(() => {
    const decipher = createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(row.nonce, 'base64url'),
    )
    decipher.setAuthTag(Buffer.from(row.tag, 'base64url'))
    return Buffer.concat([
      decipher.update(Buffer.from(row.ciphertext, 'base64url')),
      decipher.final(),
    ]).toString('utf8')
  }).pipe(Effect.orElseSucceed(() => null))
  return password === null ? null : { username: row.username, password }
})
