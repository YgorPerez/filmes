import type { DatabaseSync } from 'node:sqlite'
import { Effect } from 'effect'
import { readAccounts, writeAccounts } from '../data/DataStore.ts'
import { engineError } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import { requester, visibleSettings } from './households.ts'
import {
  forgetKeyRequest,
  lendPlatformKeys,
  letHouseholdPlay,
  mayUsePlatformKeys,
  requireAdmin,
} from './playback-gate.ts'

// The Pedido da Chave do Finder (#4022, spec #4020): a Dono member of a Casa
// without a debrid key asks for the Chaves do Finder, and an admin approves or
// refuses it in Operações (`playbackHouseholds` lists them). One open request
// per Casa, `platform_key_requests` in users.sqlite: the Casa and the day,
// never who asked.

/** The Casa may ask, or asked on `requestedOn` and waits. */
export type PlatformKeyRequest = { readonly requestedOn: string | null }

const requestedOn = (db: DatabaseSync, household: string) => {
  const row = db
    .prepare(
      'SELECT requested_on FROM platform_key_requests WHERE household = ?',
    )
    .get(household)
  return row === undefined ? null : String(row['requested_on'])
}

/** Null once the Casa has nothing to ask: it may use the Chaves do Finder, or
 * has a key of its own. A request made before that key still waits. */
const requestOf = (
  db: DatabaseSync,
  household: string,
): PlatformKeyRequest | null => {
  if (mayUsePlatformKeys(db, household)) return null
  const day = requestedOn(db, household)
  const ownKey = db
    .prepare('SELECT 1 FROM household_debrid WHERE household = ?')
    .get(household)
  return day === null && ownKey !== undefined ? null : { requestedOn: day }
}

/** What one of the Casa's Donos reads of its request. */
export const platformKeyRequest = Effect.fnUntraced(function* (input: {
  readonly household: string
}) {
  yield* visibleSettings(input.household, yield* requester)
  return yield* readAccounts((db) => requestOf(db, input.household))
})

/** One of the Casa's Donos asks. `fresh` when this call made the request:
 * only then are the admins told (`sendPlatformKeyRequest`). */
export const requestPlatformKey = Effect.fnUntraced(function* (input: {
  readonly household: string
}) {
  const { household } = input
  const dono = yield* requester
  const { today } = yield* Run
  const asked = yield* writeAccounts(
    (db) => {
      const before = requestOf(db, household)
      if (before === null) return null
      if (before.requestedOn !== null)
        return { requestedOn: before.requestedOn, fresh: false }
      db.prepare(
        'INSERT INTO platform_key_requests (household, requested_on) VALUES (?, ?)',
      ).run(household, today)
      return { requestedOn: today, fresh: true }
    },
    visibleSettings(household, dono),
  )
  return (
    asked ??
    (yield* engineError(
      'invalid_usage',
      'esta Casa já tem uma chave de debrid',
      'key_not_needed',
    ))
  )
})

/** An admin's answer, in one transaction with what it changes: `use` runs
 * only while the request still waits. */
const answer = Effect.fnUntraced(function* (
  household: string,
  use: (db: DatabaseSync, today: string) => void,
) {
  yield* requireAdmin('só um admin responde a um pedido da Chave do Finder')
  const { today } = yield* Run
  const waited = yield* writeAccounts((db) => {
    if (!forgetKeyRequest(db, household)) return false
    use(db, today)
    return true
  })
  if (!waited)
    return yield* engineError(
      'invalid_usage',
      'este pedido já foi respondido',
      'key_request_answered',
    )
  return { household }
})

/** Lets the Casa play and use the Chaves do Finder. */
export const approvePlatformKeyRequest = (input: {
  readonly household: string
}) =>
  answer(input.household, (db, today) => {
    letHouseholdPlay(db, input.household, today)
    lendPlatformKeys(db, input.household, today)
  })

/** Takes the request away and changes nothing else: the Casa may ask again. */
export const refusePlatformKeyRequest = (input: {
  readonly household: string
}) => answer(input.household, () => undefined)
