import type { DatabaseSync } from 'node:sqlite'
import { Effect, Result } from 'effect'
import { readAccounts, writeAccounts } from '../data/DataStore.ts'
import { Today } from '../runtime/EngineError.ts'
import {
  checkDebridKey,
  type DebridService,
  type HouseholdDebridStatus,
} from './households.ts'
import { requireAdmin } from './playback-gate.ts'
import { seal, sealedOf, sealingKey, unseal } from './sealed.ts'

// The Chaves do Finder (#3448, ADR 0020): one key per debrid service, kept by
// the admins and shared by the Casas one of them authorizes
// (`household_platform_key`, in `playback-gate.ts`). Sealed like a Casa's
// (`sealed.ts`), in the admins' order. Nothing plays through them yet.

const admin = requireAdmin('só um admin cuida das Chaves do Finder')

const encryptionKey = sealingKey('usar as Chaves do Finder')

/** A Chave do Finder's service and the day it was saved; never the key. */
export type PlatformKey = Pick<
  HouseholdDebridStatus,
  'service' | 'configuredOn'
>

const rows = (db: DatabaseSync) =>
  db
    .prepare(
      'SELECT service, configured_on, nonce, tag, ciphertext FROM platform_keys ORDER BY position',
    )
    .all()
    .map((row) => ({
      service: String(row['service']) as DebridService,
      configuredOn: String(row['configured_on']),
      sealed: sealedOf(row),
    }))

/** The Chaves do Finder in the order they are used, for the admins'
 * Operações. */
export const platformKeys = Effect.gen(function* () {
  yield* admin
  const found = yield* readAccounts(rows)
  return found.map(({ service, configuredOn }): PlatformKey => ({
    service,
    configuredOn,
  }))
})

/** Server only: each clear key, to ask its service for the account; null for
 * one that no longer opens (the secret changed). Never send it to a page. */
export const platformKeyCredentials = Effect.gen(function* () {
  yield* admin
  const found = yield* readAccounts(rows)
  if (found.length === 0) return []
  const key = yield* encryptionKey
  return found.map(({ service, sealed }) => ({
    service,
    key: Result.getOrNull(Result.try(() => unseal(key, sealed))),
  }))
})

/** Keeps the service's key: in the place of the one it had, or last. The
 * caller checked it with the service first. */
export const setPlatformKey = Effect.fnUntraced(function* (input: {
  readonly service: DebridService
  readonly key: string
}) {
  yield* admin
  yield* checkDebridKey(input)
  const sealed = seal(yield* encryptionKey, input.key)
  const configuredOn = yield* (yield* Today).date
  yield* writeAccounts((db) => {
    db.prepare(
      `INSERT INTO platform_keys (service, position, configured_on, nonce, tag, ciphertext)
       VALUES (?, (SELECT coalesce(max(position), 0) + 1 FROM platform_keys), ?, ?, ?, ?)
       ON CONFLICT (service) DO UPDATE SET
         configured_on = excluded.configured_on,
         nonce = excluded.nonce,
         tag = excluded.tag,
         ciphertext = excluded.ciphertext`,
    ).run(
      input.service,
      configuredOn,
      sealed.nonce,
      sealed.tag,
      sealed.ciphertext,
    )
  })
  return { service: input.service, configuredOn } satisfies PlatformKey
})

/** Moves a key one place up (-1) or down (1); one at the end stays. */
export const movePlatformKey = Effect.fnUntraced(function* (input: {
  readonly service: DebridService
  readonly by: -1 | 1
}) {
  yield* admin
  yield* writeAccounts((db) => {
    const order = rows(db).map((row) => row.service)
    const from = order.indexOf(input.service)
    const other = order[from + input.by]
    if (from < 0 || other === undefined) return
    order[from + input.by] = input.service
    order[from] = other
    const place = db.prepare(
      'UPDATE platform_keys SET position = ? WHERE service = ?',
    )
    for (const [index, service] of order.entries())
      place.run(index + 1, service)
  })
})

export const removePlatformKey = Effect.fnUntraced(function* (input: {
  readonly service: DebridService
}) {
  yield* admin
  yield* writeAccounts((db) => {
    db.prepare('DELETE FROM platform_keys WHERE service = ?').run(input.service)
  })
})
