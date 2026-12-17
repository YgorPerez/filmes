import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { Effect } from 'effect'
import { readAccounts, writeAccounts } from '../data/DataStore.ts'
import { engineError, Today } from '../runtime/EngineError.ts'
import { encryptionKey, requester, visible } from './households.ts'

// A Casa's DeepL Free key (#1944, map #1932): the server translates a
// subtitle with it when none exists in the profile's language. Sealed like
// the debrid key (AES-GCM under FILMES_DEBRID_CHAVE), in users.sqlite and
// outside the documents, so "Baixar meus dados" never carries it. A Dono
// member sets and removes it and reads only the date; the clear key goes
// only to the server, after a playback was authorized for the Casa.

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
        nonce: String(found['nonce']),
        tag: String(found['tag']),
        ciphertext: String(found['ciphertext']),
      }
}

export const readHouseholdDeepl = Effect.fnUntraced(function* (input: {
  readonly household: string
}) {
  const dono = yield* requester
  yield* visible(input.household, dono)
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
  yield* visible(input.household, dono)
  const clear = input.key.trim()
  if (clear.length === 0 || clear.length > KEY_MAX || /\s/.test(clear))
    return yield* engineError('invalid_usage', 'a chave do DeepL é inválida')
  const key = yield* encryptionKey
  const configuredOn = yield* (yield* Today).date
  const nonce = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, nonce)
  const ciphertext = Buffer.concat([
    cipher.update(clear, 'utf8'),
    cipher.final(),
  ])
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
        nonce.toString('base64url'),
        cipher.getAuthTag().toString('base64url'),
        ciphertext.toString('base64url'),
      )
    },
    visible(input.household, dono),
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
    visible(input.household, dono),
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
    try: () => {
      const decipher = createDecipheriv(
        'aes-256-gcm',
        key,
        Buffer.from(found.nonce, 'base64url'),
      )
      decipher.setAuthTag(Buffer.from(found.tag, 'base64url'))
      return Buffer.concat([
        decipher.update(Buffer.from(found.ciphertext, 'base64url')),
        decipher.final(),
      ]).toString('utf8')
    },
    catch: () =>
      engineError('invalid_usage', 'não foi possível abrir a chave do DeepL'),
  })
})
