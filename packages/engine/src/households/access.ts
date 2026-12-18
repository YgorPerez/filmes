import { createHash } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { Effect } from 'effect'
import { readAccounts, writeAccounts } from '../data/DataStore.ts'
import { Today } from '../runtime/EngineError.ts'
import type { Household } from './Household.ts'
import { requester, visible } from './households.ts'
import { seal, sealedOf, sealingKey, unseal } from './sealed.ts'

// The Acesso compartilhado's status (#2135, map #2129): the identifier is
// kept sealed like the debrid key, next to the hash sign-in uses (the
// Casa's `household_login`), and shown back only to a Dono member. A login
// set before it was kept, or without the sealing key, reads as its date.

/** Whether the Casa has a shared access; never the password. */
export interface HouseholdAccessStatus {
  /** Absent for a login set before #2135. */
  readonly identifier?: string
  /** `YYYY-MM-DD`; absent when nothing says when it was set. */
  readonly configuredOn?: string
}

/** The hash of the identifier, as `household_login` keeps it. */
export const identifierHash = (value: string) =>
  createHash('sha256').update(value.trim().toLowerCase()).digest('hex')

const loginHash = (h: Household) => {
  const saved = h.rest.get('household_login')
  return typeof saved === 'string' ? saved.split('.')[0] : undefined
}

/** Keeps the identifier just set, sealed when the key is there. */
export const keepAccessIdentifier = Effect.fnUntraced(function* (
  household: string,
  identifier: string,
) {
  const key = yield* Effect.option(sealingKey('guardar o identificador'))
  const sealed = key._tag === 'Some' ? seal(key.value, identifier.trim()) : null
  const configuredOn = yield* (yield* Today).date
  yield* writeAccounts((db) => {
    db.prepare(
      `INSERT INTO household_access (household, configured_on, nonce, tag, ciphertext)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (household) DO UPDATE SET
         configured_on = excluded.configured_on,
         nonce = excluded.nonce,
         tag = excluded.tag,
         ciphertext = excluded.ciphertext`,
    ).run(
      household,
      configuredOn,
      sealed?.nonce ?? null,
      sealed?.tag ?? null,
      sealed?.ciphertext ?? null,
    )
  })
})

const row = (db: DatabaseSync, household: string) =>
  db
    .prepare(
      'SELECT configured_on, nonce, tag, ciphertext FROM household_access WHERE household = ?',
    )
    .get(household)

export const readHouseholdAccess = Effect.fnUntraced(function* (input: {
  readonly household: string
}) {
  const h = yield* visible(input.household, yield* requester)
  const hash = loginHash(h)
  if (!hash) return null
  const found = yield* readAccounts((db) => row(db, input.household))
  if (found === undefined) return {} satisfies HouseholdAccessStatus
  const configuredOn = String(found['configured_on'])
  if (found['ciphertext'] === null) return { configuredOn }
  const key = yield* Effect.option(sealingKey('ler o identificador'))
  const identifier = key._tag === 'Some' ? opened(key.value, found) : undefined
  if (identifier === undefined) return { configuredOn }
  // Another identifier than the hash's: the Casa's document came from
  // elsewhere (a restore), so neither the name nor the date is its own.
  return identifierHash(identifier) === hash
    ? ({ identifier, configuredOn } satisfies HouseholdAccessStatus)
    : {}
})

const opened = (key: Buffer, found: Record<string, unknown>) => {
  try {
    return unseal(key, sealedOf(found))
  } catch {
    return undefined
  }
}

/** The Casa is gone: so is its row. */
export const forgetHouseholdAccess = (db: DatabaseSync, household: string) => {
  db.prepare('DELETE FROM household_access WHERE household = ?').run(household)
}
