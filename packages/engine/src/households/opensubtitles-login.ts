import { Effect } from 'effect'
import { readAccounts, writeAccounts } from '../data/DataStore.ts'
import { engineError, Today } from '../runtime/EngineError.ts'
import { requester, visibleSettings } from './households.ts'
import { type Sealed, seal, sealedOf, sealingKey, unseal } from './sealed.ts'

// The Casa's OpenSubtitles.com login (#1956, map #1932): the app's API key
// plus this account lifts the download quota from the anonymous one to the
// account's. Sealed like the debrid key (`sealed.ts`); only the user name and
// the date are read back.

export interface HouseholdOpenSubtitlesStatus {
  readonly username: string
  readonly configuredOn: string
}

const LIMIT = 256

const encryptionKey = sealingKey('guardar o login do OpenSubtitles')

type Row = Sealed & {
  username: string
  configuredOn: string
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
          ...sealedOf(row),
        }
  })

/** The linked account's user name and date; the password is never read
 * back. Null when the Casa uses the app's anonymous quota. */
export const readHouseholdOpenSubtitles = Effect.fnUntraced(function* (input: {
  readonly household: string
}) {
  const dono = yield* requester
  yield* visibleSettings(input.household, dono)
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
  yield* visibleSettings(input.household, dono)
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
  const sealed = seal(yield* encryptionKey, input.password)
  const configuredOn = yield* (yield* Today).date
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
        sealed.nonce,
        sealed.tag,
        sealed.ciphertext,
      )
    },
    visibleSettings(input.household, dono),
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
      visibleSettings(input.household, dono),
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
  const key = yield* encryptionKey.pipe(Effect.orElseSucceed(() => null))
  if (key === null) return null
  const password = yield* Effect.try(() => unseal(key, row)).pipe(
    Effect.orElseSucceed(() => null),
  )
  return password === null ? null : { username: row.username, password }
})
