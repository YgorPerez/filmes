import { Effect } from 'effect'
import { readAccounts } from '../data/DataStore.ts'
import { readPeople } from '../people/people.ts'
import { engineError } from '../runtime/EngineError.ts'
import { accountBehind, ownSignIn } from '../runtime/Run.ts'
import { membershipOf, readHouseholdFile } from './Household.ts'
import { checkPin, invalidPin } from './pin-limit.ts'

// The profile in use of a signed-in browser (#3676, spec #3671): a Conta opens the profile of someone in one of its
// Casas, whole, and her PIN is what protects her. The app keeps `OpenedProfile` with the login and asks
// `profileInUse` at every request, so whoever leaves the Casa, sets or changes the PIN, or is gone, loses it at
// once. Both run as the Conta that signed in (`account`), never as the profile it opened.

/** What was true when the profile was opened, and must stay so. */
export interface OpenedProfile {
  /** Her slug. */
  readonly person: string
  /** The Casa both are in; null for the Conta's own profile. */
  readonly household: string | null
  /** The memberships of both in it (`membershipOf`). */
  readonly membership: string
  readonly signedMembership: string
  /** Names the PIN she had; null without one. */
  readonly pin: string | null
}

const pinOf = (person: string) =>
  readAccounts((db) => {
    const salt = db
      .prepare('SELECT salt FROM profile_pins WHERE person = ?')
      .get(person)?.['salt']
    return salt === undefined ? null : String(salt)
  })

const personOf = (slug: string) =>
  Effect.map(readPeople, (people) => people.find((p) => p.slug === slug))

/** The Conta's own Pessoa. */
const signed = Effect.gen(function* () {
  yield* ownSignIn
  const access = yield* accountBehind
  if (access === null)
    return yield* engineError(
      'invalid_usage',
      'só quem entrou com a própria Conta abre um perfil',
      'no_account',
    )
  return access.self
})

/** The profile as `household` has it now; null when one of the two is not in
 * it. Her own needs no Casa. */
const standing = Effect.fnUntraced(function* (
  self: string,
  person: string,
  household: string | null,
) {
  if (person === self)
    return { household: null, membership: '', signedMembership: '' }
  const h = household === null ? null : yield* readHouseholdFile(household)
  if (!h?.members.includes(self) || !h.members.includes(person)) return null
  return {
    household: h.slug,
    membership: membershipOf(h, person),
    signedMembership: membershipOf(h, self),
  }
})

/** Opens the profile of `person`, in a Casa the Conta shares with her, or the
 * Conta's own again. One with a PIN takes it, at every change. */
export const openProfile = Effect.fnUntraced(function* (input: {
  readonly person: string
  readonly household?: string | undefined
  readonly pin?: string | undefined
}) {
  const self = yield* signed
  const { person } = input
  const now = yield* standing(self, person, input.household ?? null)
  // The same words for a slug that is no one's: it says nothing of it.
  if (now === null || !(yield* personOf(person)))
    return yield* engineError(
      'unknown_person',
      'nenhuma Casa sua tem este perfil',
    )
  const pin =
    (yield* pinOf(person)) === null
      ? null
      : input.pin === undefined
        ? yield* invalidPin()
        : yield* checkPin(person, input.pin)
  return { person, ...now, pin } satisfies OpenedProfile
})

/** The profile opened as `opened`, or null when something of it changed. */
export const profileInUse = Effect.fnUntraced(function* (
  opened: OpenedProfile,
) {
  const self = yield* signed
  const now = yield* standing(self, opened.person, opened.household)
  if (
    now === null ||
    now.household !== opened.household ||
    now.membership !== opened.membership ||
    now.signedMembership !== opened.signedMembership ||
    (yield* pinOf(opened.person)) !== opened.pin
  )
    return null
  const person = yield* personOf(opened.person)
  if (!person) return null
  const theme = person.audioProfile?.theme
  return {
    person: person.slug,
    name: person.name,
    /** The Conta's own profile, not someone else's. */
    own: person.slug === self,
    ...(theme && { theme }),
  }
})
