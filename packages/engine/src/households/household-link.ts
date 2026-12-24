import { randomBytes } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { Effect } from 'effect'
import { readAccounts, writeAccounts } from '../data/DataStore.ts'
import { Today } from '../runtime/EngineError.ts'
import { digest, inPerson, login, loginDenied, opened } from './access.ts'
import { readHouseholdFile } from './Household.ts'
import type { HouseholdAccess } from './history.ts'
import { seal, sealingKey } from './sealed.ts'

// The Link da Casa (#3205, spec #3166, D31): whoever has it enters the Casa
// as with its password, for 7 days and any number of people. A Casa has one
// at a time, so a Dono always sees every link that works and cancelling it
// ends them all. Its token is 256 random bits and says nothing about the
// password. It holds the revision (salt) of the login it was made under, so
// a new password ends it even if its row is still there.

/** How many days a link works, the day it is made among them. */
const VALID_DAYS = 7

interface HouseholdLink {
  readonly token: string
  /** `YYYY-MM-DD`, the first day it no longer works. */
  readonly expiresOn: string
}

const addDays = (iso: string, days: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000)
    .toISOString()
    .slice(0, 10)

const WORKING =
  'SELECT token_hash, expires_on, nonce, tag, ciphertext FROM household_links WHERE household = ? AND revision = ? AND expires_on > ?'

/** The Casa's link, to a Dono member in person: the one that works, or a
 * new one. */
export const shareHousehold = Effect.fnUntraced(function* (input: {
  readonly household: string
}) {
  const { household } = input
  yield* inPerson(household)
  const key = yield* sealingKey('fazer o link da Casa')
  const today = yield* (yield* Today).date
  let revision = ''
  return yield* writeAccounts(
    (db): HouseholdLink => {
      const row = db.prepare(WORKING).get(household, revision, today)
      const token = opened(key, row)
      return token !== undefined && row?.['token_hash'] === digest(token)
        ? { token, expiresOn: String(row['expires_on']) }
        : newLink(db, key, { household, revision, today })
    },
    // Read again under the lock: who asks, and the login as it is now.
    Effect.tap(inPerson(household), ({ salt }) =>
      Effect.sync(() => {
        revision = salt
      }),
    ),
  )
})

function newLink(
  db: DatabaseSync,
  key: Buffer,
  {
    household,
    revision,
    today,
  }: { household: string; revision: string; today: string },
): HouseholdLink {
  const token = randomBytes(32).toString('base64url')
  const expiresOn = addDays(today, VALID_DAYS)
  const sealed = seal(key, token)
  db.prepare(
    'DELETE FROM household_links WHERE household = ? OR expires_on <= ?',
  ).run(household, today)
  db.prepare(
    'INSERT INTO household_links (household, token_hash, revision, expires_on, nonce, tag, ciphertext) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(
    household,
    digest(token),
    revision,
    expiresOn,
    sealed.nonce,
    sealed.tag,
    sealed.ciphertext,
  )
  return { token, expiresOn }
}

/** Ends the Casa's link. Who already entered stays until the password
 * changes, as with the password. */
export const cancelHouseholdLink = Effect.fnUntraced(function* (input: {
  readonly household: string
}) {
  yield* writeAccounts((db) => {
    db.prepare('DELETE FROM household_links WHERE household = ?').run(
      input.household,
    )
  }, inPerson(input.household))
})

/** The Casa a working token enters and its login; null for any other. */
export const linked = Effect.fnUntraced(function* (token: string) {
  const today = yield* (yield* Today).date
  const row = yield* readAccounts((db) =>
    db
      .prepare(
        'SELECT household, revision FROM household_links WHERE token_hash = ? AND expires_on > ?',
      )
      .get(digest(token), today),
  )
  if (row === undefined) return null
  const h = yield* readHouseholdFile(String(row['household']))
  return h !== null && login(h)?.salt === row['revision'] ? h : null
})

/** The Casa and its name, for who opened its link to confirm; null when the
 * link does not work, without saying why. */
export const readHouseholdLink = (token: string) =>
  Effect.map(linked(token), (h) => h && { household: h.slug, name: h.name })

/** Enters the Casa by its link: the same access the password gives. */
export const signInHouseholdLink = Effect.fnUntraced(function* (token: string) {
  const h = yield* linked(token)
  const saved = h && login(h)
  if (!h || !saved) return yield* loginDenied()
  return {
    household: h.slug,
    revision: saved.salt,
    session: randomBytes(32).toString('hex'),
  } satisfies HouseholdAccess
})
