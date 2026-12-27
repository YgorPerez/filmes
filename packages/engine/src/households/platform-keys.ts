import { createHmac } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { Effect, Result } from 'effect'
import { readAccounts, writeAccounts } from '../data/DataStore.ts'
import { Today } from '../runtime/EngineError.ts'
import {
  checkDebridKey,
  debridStatuses,
  playingDebridsOf,
  playsService,
  readHouseholdDebrid,
  reader,
  visibleToPlay,
  type DebridService,
  type HouseholdDebridStatus,
} from './households.ts'
import { mayUsePlatformKeys, requireAdmin } from './playback-gate.ts'
import { seal, sealedOf, sealingKey, unseal } from './sealed.ts'

// The Chaves do Finder (#3448, ADR 0020): one key per debrid service, kept by
// the admins and shared by the Casas one of them authorizes
// (`household_platform_key`, in `playback-gate.ts`). Sealed like a Casa's
// (`sealed.ts`), in the admins' order. A Casa without a key that plays plays
// through them (#3450): `playingCredentialOf`.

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

/** The Chaves do Finder of services that play, for a Casa that may use them. */
const lentRows = (db: DatabaseSync, household: string) =>
  mayUsePlatformKeys(db, household)
    ? rows(db).filter(({ service }) => playsService(service))
    : []

/** The first Chave do Finder the Casa may play with. One that no longer opens
 * (the secret changed) is passed over: Operações asks an admin to save it
 * again. */
const lentCredential = Effect.fnUntraced(function* (household: string) {
  const lent = yield* readAccounts((db) => lentRows(db, household))
  if (lent.length === 0) return null
  const secret = yield* encryptionKey
  for (const { service, sealed } of lent) {
    const key = Result.getOrNull(Result.try(() => unseal(secret, sealed)))
    if (key !== null)
      return { service, key, plays: true, platform: true as const }
  }
  return null
})

/** The clear key the Casa plays with now: its first of a service that plays,
 * else a Chave do Finder it may use (`platform`), else its own, which plays
 * nothing yet. Beside its own that plays go the `others` that do, in the
 * Casa's order (#3455), and the Chave do Finder it may use when all of them
 * fail (`fallback`, #3451): the engine knows no key's state,
 * so the caller decides. `reference` names a key to whoever got a file from
 * it, and says nothing of the key; another Casa's for the same key is another
 * one. Server only, for a caller that already proved its right to the Casa. */
export const playingCredentialOf = Effect.fnUntraced(function* (
  household: string,
) {
  const [own = null, ...others] = yield* playingDebridsOf(household)
  const lent = yield* lentCredential(household)
  const found = own?.plays ? own : (lent ?? own)
  if (found === null) return null
  const secret = yield* encryptionKey
  const named = <C extends { service: string; key: string }>(one: C) => ({
    ...one,
    reference: createHmac('sha256', secret)
      .update(JSON.stringify([household, one.service, one.key]))
      .digest('base64url'),
  })
  return {
    ...named(found),
    ...(found === own &&
      others.length > 0 && { others: others.map((one) => named(one)) }),
    ...(found === own && own.plays && lent && { fallback: named(lent) }),
  }
})

/** Whether the Casa may use a Chave do Finder that plays, for one of its
 * Donos (#3451). */
export const householdPlatformKey = Effect.fnUntraced(function* (input: {
  readonly household: string
}) {
  // Refuses whoever is not one of them.
  yield* readHouseholdDebrid(input)
  return yield* lends(input.household)
})
const lends = (household: string) =>
  readAccounts((db) => lentRows(db, household).length > 0)

/** Whether the Casa, seen by one of its Donos or in the profile of one of its
 * people that someone else opened, plays through a debrid: its own
 * or a Chave do Finder. */
export const playsThroughDebrid = Effect.fnUntraced(function* (
  household: string,
) {
  yield* visibleToPlay(household, yield* reader)
  const own = yield* debridStatuses(household)
  return own.some(({ plays }) => plays) || (yield* lends(household))
})
