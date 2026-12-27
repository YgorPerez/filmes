import type { DatabaseSync } from 'node:sqlite'
import { Effect } from 'effect'
import { readAccounts, writeAccounts } from '../data/DataStore.ts'
import { casefold } from '../compat/text.ts'
import { readPersonBySlug } from '../people/people.ts'
import { AccountAccess, accountBehind, ownSignIn, Run } from '../runtime/Run.ts'
import { engineError } from '../runtime/EngineError.ts'
import { PLAYBACK_TERMS } from '../people/terms.ts'
import { readHouseholdFile, readHouseholds } from './Household.ts'
import { platformOpens, type PlatformOpens } from './platform-opens.ts'

// Reprodução liberada (#2610): only a Casa an admin enabled gets playback sources. The mark is a row of
// `household_playback` in users.sqlite, outside the Casa's document, so no member turns it on. `playbackGate` is the
// one check every source resolution passes (through `playbackCredential`) and the clients read to show the play
// action. Its second condition is the Termos de reprodução (#2611): each Pessoa who plays accepted the version in
// force, on a Conta that answers for her (`responsibleAccounts`).

const enabledOn = (db: DatabaseSync, household: string) => {
  const row = db
    .prepare('SELECT enabled_on FROM household_playback WHERE household = ?')
    .get(household)
  return row === undefined ? null : String(row['enabled_on'])
}

/** The Contas that answer for a Pessoa: her own, else the ones that keep her (a profile with no Conta of its own). */
export const responsibleAccounts = (
  db: DatabaseSync,
  person: string,
): string[] => {
  const own = db.prepare('SELECT id FROM accounts WHERE person = ?').get(person)
  if (own !== undefined) return [String(own['id'])]
  return db
    .prepare(
      "SELECT account FROM person_access WHERE person = ? AND role = 'keeper'",
    )
    .all(person)
    .map((row) => String(row['account']))
}

const acceptedOn = (db: DatabaseSync, account: string) => {
  const version = db
    .prepare('SELECT playback_terms_version FROM accounts WHERE id = ?')
    .get(account)?.['playback_terms_version']
  return typeof version === 'number' && version >= PLAYBACK_TERMS.version
}

/** Whether a Conta that answers for her accepted the Termos de reprodução in force. A Pessoa no Conta answers for
 * counts on the Conta that asks (`requester`); with none (a paired device, a script) she has no one to ask: the
 * fixture's Pessoas of before sign-up, never one made in the app. */
const termsAccepted = (
  db: DatabaseSync,
  person: string,
  requester: string | null,
) => {
  const own = responsibleAccounts(db, person)
  const accounts = own.length > 0 || requester === null ? own : [requester]
  return accounts.length === 0 || accounts.some((a) => acceptedOn(db, a))
}

/** Whether the Casa may play: `off` until an admin enabled it, then `terms` while one of `players` has not accepted
 * the Termos de reprodução in force, else `open`. Without players, only the Casa counts: whether it shows the play
 * action, where the play itself asks for the terms. */
export type PlaybackGate = 'open' | 'off' | 'terms'

export const playbackGate = Effect.fnUntraced(function* (
  household: string,
  players: readonly string[] = [],
) {
  const requester = (yield* accountBehind)?.account ?? null
  return yield* readAccounts((db): PlaybackGate => {
    if (enabledOn(db, household) === null) return 'off'
    return players.every((person) => termsAccepted(db, person, requester))
      ? 'open'
      : 'terms'
  })
})

/** The refusals of a gate that is not open, by its state. */
const PLAYBACK_REFUSALS = {
  off: 'A reprodução não está liberada nesta Casa.',
  terms: 'Aceite os Termos de reprodução antes de assistir.',
} as const

/** The refusal of a gate that is not open. */
const playbackRefusal = (gate: Exclude<PlaybackGate, 'open'>) =>
  engineError(
    'invalid_usage',
    PLAYBACK_REFUSALS[gate],
    gate === 'off' ? 'playback_off' : 'playback_terms',
  )

/** Fails with the gate's refusal unless it is open for `players`. */
export const requirePlayback = Effect.fnUntraced(function* (
  household: string,
  players: readonly string[] = [],
) {
  const gate = yield* playbackGate(household, players)
  if (gate !== 'open') return yield* playbackRefusal(gate)
})

/** Records that `person` accepted the Termos de reprodução of `version`, today, on each Conta that answers for her:
 * her own, or the ones that keep a profile with no Conta of its own, else the Conta that asks. Only the version in
 * force is accepted. The caller checked that she plays in the Casa (`acceptPlaybackTerms`). */
export const recordPlaybackTerms = Effect.fnUntraced(function* (input: {
  readonly person: string
  readonly version: number
}) {
  if (input.version !== PLAYBACK_TERMS.version)
    return yield* playbackRefusal('terms')
  const { today } = yield* Run
  const requester = (yield* accountBehind)?.account
  const accounts = yield* writeAccounts((db) => {
    const own = responsibleAccounts(db, input.person)
    const found = own.length || requester === undefined ? own : [requester]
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
          pending: people.filter((person) => !termsAccepted(db, person, null)),
        },
  )

/** Fails with `not_admin` and `refusal` unless the Conta's own Pessoa is an
 * admin. */
export const requireAdmin = Effect.fnUntraced(function* (refusal: string) {
  yield* ownSignIn
  const access = yield* AccountAccess
  const person = access === null ? null : yield* readPersonBySlug(access.self)
  if (!person?.admin)
    return yield* engineError('invalid_usage', refusal, 'not_admin')
})
const admin = requireAdmin(
  'só um admin libera a reprodução e a Chave do Finder',
)

/** Whether an admin lets the Casa use the Chaves do Finder. */
export const mayUsePlatformKeys = (db: DatabaseSync, household: string) =>
  db
    .prepare('SELECT 1 FROM household_platform_key WHERE household = ?')
    .get(household) !== undefined

/** Lets the Casa play from `today` on; one that plays keeps its day. */
export const letHouseholdPlay = (
  db: DatabaseSync,
  household: string,
  today: string,
) =>
  db
    .prepare(
      'INSERT OR IGNORE INTO household_playback (household, enabled_on) VALUES (?, ?)',
    )
    .run(household, today)

/** Lets a Casa that plays use the Chaves do Finder. */
export const lendPlatformKeys = (
  db: DatabaseSync,
  household: string,
  today: string,
) =>
  db
    .prepare(
      'INSERT OR IGNORE INTO household_platform_key (household, authorized_on) VALUES (?, ?)',
    )
    .run(household, today)

/** Takes the Casa's Pedido da Chave do Finder (#4022) away; false without
 * one. */
export const forgetKeyRequest = (db: DatabaseSync, household: string) =>
  Number(
    db
      .prepare('DELETE FROM platform_key_requests WHERE household = ?')
      .run(household).changes,
  ) > 0

/** The day of each Casa's row in `table`, by its slug. */
const daysOf = (db: DatabaseSync, table: string, day: string) =>
  new Map(
    db
      .prepare(`SELECT household, ${day} AS day FROM ${table}`)
      .all()
      .map((row) => [String(row['household']), String(row['day'])]),
  )

/** Every Casa, whether it plays, whether it may use the Chaves do Finder
 * (#3448), when it asked for them (#4022) and what it opened (#3452) and checked (#3456) through them by day, by name, for the admins' Operações. */
export const playbackHouseholds = Effect.gen(function* () {
  yield* admin
  const households = yield* readHouseholds
  const { today } = yield* Run
  const { plays, lent, asked, opens } = yield* readAccounts((db) => ({
    plays: daysOf(db, 'household_playback', 'enabled_on'),
    lent: daysOf(db, 'household_platform_key', 'authorized_on'),
    asked: daysOf(db, 'platform_key_requests', 'requested_on'),
    opens: platformOpens(db, today),
  }))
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
      enabledOn: plays.get(h.slug) ?? null,
      platformKeyOn: lent.get(h.slug) ?? null,
      keyRequestedOn: asked.get(h.slug) ?? null,
      platformOpens: (opens.get(h.slug) ?? []).map(
        ({ day, opens, checks }): PlatformOpens => ({ day, opens, checks }),
      ),
    }))
})

const knownHousehold = Effect.fnUntraced(function* (household: string) {
  if ((yield* readHouseholdFile(household)) === null)
    return yield* engineError(
      'unknown_household',
      `nenhuma Casa '${household}'`,
    )
})

/** An admin turns the Casa's playback on or off. Off, its authorization to
 * use the Chaves do Finder goes too (`ON DELETE CASCADE`). */
export const setHouseholdPlayback = Effect.fnUntraced(function* (input: {
  readonly household: string
  readonly enabled: boolean
}) {
  yield* admin
  yield* knownHousehold(input.household)
  const { today } = yield* Run
  yield* writeAccounts((db) =>
    input.enabled
      ? letHouseholdPlay(db, input.household, today)
      : db
          .prepare('DELETE FROM household_playback WHERE household = ?')
          .run(input.household),
  )
  return { household: input.household, playback: input.enabled }
})

/** An admin lets the Casa use the Chaves do Finder (#3448, ADR 0020), or no
 * more. Only a Casa with Reprodução liberada may be let; being let answers its
 * request (#4022). */
export const setHouseholdPlatformKey = Effect.fnUntraced(function* (input: {
  readonly household: string
  readonly enabled: boolean
}) {
  yield* admin
  yield* knownHousehold(input.household)
  const { today } = yield* Run
  const plays = yield* writeAccounts((db) => {
    if (!input.enabled) {
      db.prepare('DELETE FROM household_platform_key WHERE household = ?').run(
        input.household,
      )
      return true
    }
    if (enabledOn(db, input.household) === null) return false
    lendPlatformKeys(db, input.household, today)
    forgetKeyRequest(db, input.household)
    return true
  })
  if (!plays) return yield* playbackRefusal('off')
  return { household: input.household, platformKey: input.enabled }
})
