import { Clock, Effect } from 'effect'
import { timingSafeEqual } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { derive } from './access.ts'
import { AccountAccess } from '../runtime/Run.ts'
import { EngineError } from '../runtime/EngineError.ts'
import { writeAccounts } from '../data/DataStore.ts'

// How many times a PIN is tried (#3675). It guards everything of a Pessoa and has 10,000 values, so the count is of
// the profile, whoever types and from wherever, and lives in users.sqlite, where a restart keeps it. An attempt is
// counted before its PIN is checked, in the transaction that read the count: PINs sent together never get more tries
// than one after another, nor does one whose answer never came. The right PIN, a new PIN and its removal clear it.
//
// Whoever is on a device of the Casa can make her profile wait. What is typed with her own Conta therefore waits only
// for its own wrong ones, though everyone waits for them too, and changing the PIN with it never waits.

/** Wrong PINs before the first wait. */
const FREE = 4
/** The wait after each wrong PIN from there on, in minutes; the last one
 * repeats. Four tries a day take years to go through the PINs. */
const WAITS_MIN = [1, 5, 15, 60, 360] as const

const waitMs = (wrong: number) =>
  wrong <= FREE
    ? 0
    : (WAITS_MIN[wrong - FREE - 1] ?? WAITS_MIN[WAITS_MIN.length - 1]!) * 60_000

const seconds = (ms: number) => Math.ceil(ms / 1000)

/** The PIN was refused; `wait`, in ms, when that one made the profile wait. */
export const invalidPin = (wait = 0) =>
  new EngineError({
    code: 'invalid_usage',
    message: 'Confira o PIN do perfil.',
    reason: 'profile_locked',
    ...(wait > 0 && { retryAfter: seconds(wait) }),
  })

/** The PIN was not looked at: the profile still waits. */
const pinWaits = (left: number) =>
  new EngineError({
    code: 'rate_limited',
    message: 'Muitas tentativas de PIN neste perfil. Espere para tentar.',
    reason: 'profile_locked',
    retryAfter: seconds(left),
  })

const countWrong = (
  db: DatabaseSync,
  person: string,
  own: boolean,
  now: number,
) => {
  const row = db
    .prepare('SELECT * FROM profile_pin_attempts WHERE person = ?')
    .get(person)
  const count = (name: string) => Number(row?.[name] ?? 0)
  const left = count(own ? 'own_waits_until' : 'waits_until') - now
  if (left > 0) return { left }
  const wrong = count('wrong') + 1
  const ownWrong = count('own_wrong') + (own ? 1 : 0)
  // A shorter wait never takes the place of what is left of a longer one.
  const until = Math.max(count('waits_until'), now + waitMs(wrong))
  const wait = waitMs(own ? ownWrong : wrong)
  db.prepare(
    'INSERT OR REPLACE INTO profile_pin_attempts VALUES (?, ?, ?, ?, ?)',
  ).run(
    person,
    wrong,
    until,
    ownWrong,
    own ? now + wait : count('own_waits_until'),
  )
  return { wait }
}

/** Counts one more try at the PIN of `person` as wrong and gives what checks
 * it, or fails while she waits. `mayTry` sees the salt first: what it
 * refuses is no try. */
const tryPin = Effect.fnUntraced(function* (
  person: string,
  mayTry: (salt: string) => boolean,
) {
  // Not in her profile opened by someone else, which is not her Conta.
  const access = yield* AccountAccess
  const own = access?.self === person && !access.borrowed
  const now = yield* Clock.currentTimeMillis
  const tried = yield* writeAccounts((db) => {
    const pin = db
      .prepare('SELECT salt, verifier FROM profile_pins WHERE person = ?')
      .get(person)
    if (typeof pin?.salt !== 'string' || typeof pin.verifier !== 'string')
      return null
    if (!mayTry(pin.salt)) return null
    const counted = countWrong(db, person, own, now)
    return { salt: pin.salt, verifier: pin.verifier, ...counted }
  })
  if (!tried) return yield* invalidPin()
  if (tried.left !== undefined) return yield* pinWaits(tried.left)
  return { salt: tried.salt, verifier: tried.verifier, wait: tried.wait }
})

/** The PIN was right: nothing is counted any more. It fails when the PIN of
 * `salt` was changed while it was checked, and leaves the new one's count. */
const rightPin = Effect.fnUntraced(function* (person: string, salt: string) {
  const current = yield* writeAccounts((db) => {
    const same = db
      .prepare('SELECT 1 FROM profile_pins WHERE person = ? AND salt = ?')
      .get(person, salt)
    if (!same) return false
    db.prepare('DELETE FROM profile_pin_attempts WHERE person = ?').run(person)
    return true
  })
  if (!current) return yield* invalidPin()
})

/** The PIN `pin` of `person`, counted as a try (#3675): the salt of the one
 * that opened, or a failure. */
export const checkPin = Effect.fnUntraced(function* (
  person: string,
  pin: string,
  mayTry: (salt: string) => boolean = () => true,
) {
  if (!/^\d{4}$/.test(pin)) return yield* invalidPin()
  const row = yield* tryPin(person, mayTry)
  const actual = yield* derive(pin, row.salt)
  if (!timingSafeEqual(actual, Buffer.from(row.verifier, 'hex'))) {
    if (row.wait > 0)
      yield* Effect.logWarning(`profile PIN: waits ${row.wait / 1000} s`)
    return yield* invalidPin(row.wait)
  }
  yield* rightPin(person, row.salt)
  return row.salt
})
