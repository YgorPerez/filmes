import type { DatabaseSync } from 'node:sqlite'
import { Effect } from 'effect'
import { readAccounts, writeAccounts } from '../data/DataStore.ts'
import { casefold } from '../compat/text.ts'
import { readPersonBySlug } from '../people/people.ts'
import { AccountAccess } from '../runtime/Run.ts'
import { engineError, Today } from '../runtime/EngineError.ts'
import { readHouseholdFile, readHouseholds } from './Household.ts'

// Reprodução liberada (#2610): only a Casa an admin enabled gets playback sources. The mark is a row of
// `household_playback` in users.sqlite, outside the Casa's document, so no member turns it on. `playbackGate` is the
// one check every source resolution passes (through `playbackCredential`) and the clients read to show the play
// action; a later condition (#2611) is one more line there.

const enabledOn = (db: DatabaseSync, household: string) => {
  const row = db
    .prepare('SELECT enabled_on FROM household_playback WHERE household = ?')
    .get(household)
  return row === undefined ? null : String(row['enabled_on'])
}

/** Whether the Casa may play: the admin enabled it. */
export const playbackGate = (household: string) =>
  readAccounts((db) => enabledOn(db, household) !== null)

/** The refusal of a Casa the gate keeps closed. */
export const playbackClosed = () =>
  engineError(
    'invalid_usage',
    'A reprodução não está liberada nesta Casa.',
    'playback_off',
  )

/** Her own Pessoa, an admin. */
const admin = Effect.gen(function* () {
  const access = yield* AccountAccess
  const person = access === null ? null : yield* readPersonBySlug(access.self)
  if (!person?.admin)
    return yield* engineError(
      'invalid_usage',
      'só um admin libera a reprodução',
      'not_admin',
    )
  return person.slug
})

/** Every Casa and whether it plays, by name, for the admins' Operações. */
export const playbackHouseholds = Effect.gen(function* () {
  yield* admin
  const households = yield* readHouseholds
  const on = yield* readAccounts(
    (db) =>
      new Map(
        db
          .prepare('SELECT household, enabled_on FROM household_playback')
          .all()
          .map((row) => [String(row['household']), String(row['enabled_on'])]),
      ),
  )
  return [...households]
    .sort(
      (a, b) =>
        casefold(a.name).localeCompare(casefold(b.name)) ||
        a.slug.localeCompare(b.slug),
    )
    .map((h) => ({
      household: h.slug,
      name: h.name,
      members: h.members.length,
      enabledOn: on.get(h.slug) ?? null,
    }))
})

/** An admin turns the Casa's playback on or off. */
export const setHouseholdPlayback = Effect.fnUntraced(function* (input: {
  readonly household: string
  readonly enabled: boolean
}) {
  yield* admin
  if ((yield* readHouseholdFile(input.household)) === null)
    return yield* engineError(
      'unknown_household',
      `nenhuma Casa '${input.household}'`,
    )
  const today = yield* (yield* Today).date
  yield* writeAccounts((db) =>
    input.enabled
      ? db
          .prepare(
            'INSERT OR IGNORE INTO household_playback (household, enabled_on) VALUES (?, ?)',
          )
          .run(input.household, today)
      : db
          .prepare('DELETE FROM household_playback WHERE household = ?')
          .run(input.household),
  )
  return { household: input.household, playback: input.enabled }
})
