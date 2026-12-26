import type { DatabaseSync } from 'node:sqlite'
import { Effect } from 'effect'
import { readAccounts, writeAccounts } from '../data/DataStore.ts'
import { engineError, Today } from '../runtime/EngineError.ts'
import { requester, visibleSettings } from './households.ts'
import { seal, sealedOf, sealingKey, unseal } from './sealed.ts'

// A Casa's DeepL Free key (#1944, map #1932): the server translates a
// subtitle with it when none exists in the profile's language. Sealed like
// the debrid key (`sealed.ts`). A Dono member sets and removes it and reads
// only the date; the clear key goes only to the server, after a playback
// was authorized for the Casa.

const encryptionKey = sealingKey('usar a chave do DeepL')

/** When the Casa's key was set; never the key. */
export interface HouseholdDeeplStatus {
  readonly configuredOn: string
}

const row = (db: DatabaseSync, household: string) => {
  const found = db
    .prepare(
      'SELECT configured_on, nonce, tag, ciphertext FROM household_deepl WHERE household = ?',
    )
    .get(household)
  return found === undefined
    ? null
    : {
        configuredOn: String(found['configured_on']),
        ...sealedOf(found),
      }
}

export const readHouseholdDeepl = Effect.fnUntraced(function* (input: {
  readonly household: string
}) {
  const dono = yield* requester
  yield* visibleSettings(input.household, dono)
  const found = yield* readAccounts((db) => row(db, input.household))
  return found === null
    ? null
    : ({ configuredOn: found.configuredOn } satisfies HouseholdDeeplStatus)
})

/** The longest key taken: DeepL's are 39 letters or so. */
const KEY_MAX = 200

export const setHouseholdDeepl = Effect.fnUntraced(function* (input: {
  readonly household: string
  readonly key: string
}) {
  const dono = yield* requester
  yield* visibleSettings(input.household, dono)
  const clear = input.key.trim()
  if (clear.length === 0 || clear.length > KEY_MAX || /\s/.test(clear))
    return yield* engineError('invalid_usage', 'a chave do DeepL é inválida')
  const sealed = seal(yield* encryptionKey, clear)
  const configuredOn = yield* (yield* Today).date
  yield* writeAccounts(
    (db) => {
      db.prepare(
        `INSERT INTO household_deepl (household, configured_on, nonce, tag, ciphertext)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (household) DO UPDATE SET
           configured_on = excluded.configured_on,
           nonce = excluded.nonce,
           tag = excluded.tag,
           ciphertext = excluded.ciphertext`,
      ).run(
        input.household,
        configuredOn,
        sealed.nonce,
        sealed.tag,
        sealed.ciphertext,
      )
    },
    visibleSettings(input.household, dono),
  )
  return { configuredOn } satisfies HouseholdDeeplStatus
})

export const removeHouseholdDeepl = Effect.fnUntraced(function* (input: {
  readonly household: string
}) {
  const dono = yield* requester
  yield* writeAccounts(
    (db) => {
      db.prepare('DELETE FROM household_deepl WHERE household = ?').run(
        input.household,
      )
    },
    visibleSettings(input.household, dono),
  )
})

/** Server only: the Casa's clear key, or null. The caller already proved
 * its right to the Casa (`playbackCredential`); never send it to a device. */
export const householdDeeplKey = Effect.fnUntraced(function* (
  household: string,
) {
  const found = yield* readAccounts((db) => row(db, household))
  if (found === null) return null
  const key = yield* encryptionKey
  return yield* Effect.try({
    try: () => unseal(key, found),
    catch: () =>
      engineError('invalid_usage', 'não foi possível abrir a chave do DeepL'),
  })
})
