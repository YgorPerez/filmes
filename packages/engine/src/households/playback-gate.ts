import type { DatabaseSync } from 'node:sqlite'
import { Effect } from 'effect'
import { readAccounts, writeAccounts } from '../data/DataStore.ts'
import { casefold } from '../compat/text.ts'
import { readPersonBySlug } from '../people/people.ts'
import { AccountAccess } from '../runtime/Run.ts'
import { engineError, Today } from '../runtime/EngineError.ts'
import { PLAYBACK_TERMS } from '../people/terms.ts'
import { readHouseholdFile, readHouseholds } from './Household.ts'

// Reprodução liberada (#2610): only a Casa an admin enabled gets playback sources. The mark is a row of
// `household_playback` in users.sqlite, outside the Casa's document, so no member turns it on. `playbackGate` is the
// one check every source resolution passes (through `playbackCredential`) and the clients read to show the play
// action. Its second condition is the Termos de reprodução (#2611): who plays accepted the version in force, on the
// Conta that answers for her (`answering`).

const enabledOn = (db: DatabaseSync, household: string) => {
  const row = db
    .prepare('SELECT enabled_on FROM household_playback WHERE household = ?')
    .get(household)
  return row === undefined ? null : String(row['enabled_on'])
}

/** The Contas that answer for a Pessoa: her own, else the ones that keep her (a profile with no Conta of its own). */
const answering = (db: DatabaseSync, person: string): string[] => {
  const own = db.prepare('SELECT id FROM accounts WHERE person = ?').get(person)
  if (own !== undefined) return [String(own['id'])]
  return db
    .prepare(
      "SELECT account FROM person_access WHERE person = ? AND role = 'keeper'",
    )
    .all(person)
    .map((row) => String(row['account']))
}

/** Whether a Conta that answers for her accepted the Termos de reprodução in force. A Pessoa no Conta answers for
 * has no one to ask: the fixture's Pessoas of before sign-up, never one made in the app. */
const termsAccepted = (db: DatabaseSync, person: string) => {
  const accounts = answering(db, person)
  if (accounts.length === 0) return true
  return accounts.some((account) => {
    const row = db
      .prepare('SELECT playback_terms_version FROM accounts WHERE id = ?')
      .get(account)
    const version = row?.['playback_terms_version']
    return typeof version === 'number' && version >= PLAYBACK_TERMS.version
  })
}

/** Whether the Casa may play: `off` until an admin enabled it, then `terms` while `player` has not accepted the
 * Termos de reprodução in force, else `open`. Without a player, only the Casa counts: whether it shows the play
 * action, where the play itself asks for the terms. */
export type PlaybackGate = 'open' | 'off' | 'terms'

export const playbackGate = (household: string, player?: string) =>
  readAccounts((db): PlaybackGate => {
    if (enabledOn(db, household) === null) return 'off'
    return player === undefined || termsAccepted(db, player) ? 'open' : 'terms'
  })

/** The refusal of a Casa the gate keeps closed. */
export const playbackClosed = () =>
  engineError(
    'invalid_usage',
    'A reprodução não está liberada nesta Casa.',
    'playback_off',
  )

/** The refusal of a gate that is not open. */
export const playbackRefusal = (gate: Exclude<PlaybackGate, 'open'>) =>
  gate === 'off'
    ? playbackClosed()
    : engineError(
        'invalid_usage',
        'Aceite os Termos de reprodução antes de assistir.',
        'playback_terms',
      )

/** Records that `person` accepted the Termos de reprodução of `version`, today, on each Conta that answers for her:
 * her own, or the ones that keep a profile with no Conta of its own. Only the version in force is accepted. The
 * caller checked that she plays in the Casa (`acceptPlaybackTerms`). */
export const recordPlaybackTerms = Effect.fnUntraced(function* (input: {
  readonly person: string
  readonly version: number
}) {
  if (input.version !== PLAYBACK_TERMS.version)
    return yield* playbackRefusal('terms')
  const today = yield* (yield* Today).date
  const accounts = yield* writeAccounts((db) => {
    const found = answering(db, input.person)
    const update = db.prepare(
      'UPDATE accounts SET playback_terms_version = ?, playback_terms_on = ? WHERE id = ?',
    )
    for (const account of found) update.run(input.version, today, account)
    return found.length
  })
  if (accounts === 0)
    return yield* engineError(
      'invalid_usage',
      'Nenhuma Conta responde por este perfil.',
    )
  return { person: input.person, version: input.version, on: today }
})

/** The terms a device shows before a play, with the profiles among `people` that still have to accept them; null
 * for a Casa that does not play. */
export const playbackTermsOf = (household: string, people: readonly string[]) =>
  readAccounts((db) =>
    enabledOn(db, household) === null
      ? null
      : {
          ...PLAYBACK_TERMS,
          pending: people.filter((person) => !termsAccepted(db, person)),
        },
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
