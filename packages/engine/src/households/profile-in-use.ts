import { Effect } from 'effect'
import { readAccounts } from '../data/DataStore.ts'
import { readPeople } from '../people/people.ts'
import { engineError } from '../runtime/EngineError.ts'
import { accountBehind, ownSignIn, requestToday } from '../runtime/Run.ts'
import type { Person } from '../people/Person.ts'
import {
  currentMembers,
  faceOf,
  type HouseholdAccess,
  lockedProfiles,
  sharedHousehold,
} from './history.ts'
import { membershipOf, readHouseholdFile, readHouseholds } from './Household.ts'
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

const pinnedAmong = (people: readonly string[]) =>
  readAccounts((db) => {
    const has = db.prepare('SELECT 1 FROM profile_pins WHERE person = ?')
    return new Set(people.filter((person) => has.get(person)))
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
  /** She has just come from Google (#3678): her own opens without its PIN. */
  readonly fromGoogle?: boolean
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
  const set = yield* pinOf(person)
  const pin =
    set === null || (input.fromGoogle && person === self)
      ? set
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
  /** `own`: the Conta's own profile, not someone else's. */
  return { ...drawn(person), own: person.slug === self }
})

/** What the pages of `person` say of her. */
function drawn({ slug, name, avatar, audioProfile }: Person) {
  const theme = audioProfile?.theme
  return {
    person: slug,
    name,
    ...(avatar && { avatar }),
    ...(theme && { theme }),
  }
}

// A browser that entered with the Casa's password (#3679): the Casa stands
// where the Conta does, and nobody is signed in. `proofs` are of the PINs typed
// there (`unlockProfile`), each for six hours.

const inCasa = Effect.fnUntraced(function* (
  access: HouseholdAccess,
  person: string,
  proofs: readonly string[],
) {
  const h = yield* sharedHousehold(access)
  const member = (yield* currentMembers(h)).find((p) => p.slug === person)
  if (!member) return null
  const { locked } = yield* lockedProfiles([member], access.session, [
    ...proofs,
  ])
  if (locked.size > 0) return null
  const opened: OpenedProfile = {
    person,
    household: h.slug,
    membership: membershipOf(h, person),
    signedMembership: '',
    pin: yield* pinOf(person),
  }
  return { member, opened }
})

/** The profile of `person` as that browser opens it now; null when she is not
 * in the Casa, or is locked. Fails once the password is another. */
export const openInCasa = (
  access: HouseholdAccess,
  person: string,
  proofs: readonly string[],
) =>
  Effect.map(inCasa(access, person, proofs), (found) => found && found.opened)

/** The profile opened there as `opened`, or null when something of it
 * changed. */
export const profileInCasa = Effect.fnUntraced(function* (
  access: HouseholdAccess,
  opened: OpenedProfile,
  proofs: readonly string[],
) {
  const now = yield* inCasa(access, opened.person, proofs)
  return now !== null &&
    now.opened.household === opened.household &&
    now.opened.membership === opened.membership &&
    now.opened.pin === opened.pin
    ? drawn(now.member)
    : null
})

/** The faces of `slugs`, for any of them. */
const facesAmong = Effect.fnUntraced(function* (slugs: readonly string[]) {
  const people = new Map((yield* readPeople).map((p) => [p.slug, p]))
  const today = yield* requestToday
  const pins = yield* pinnedAmong([...new Set(slugs)])
  return (members: readonly string[]) =>
    members.flatMap((slug) => {
      const person = people.get(slug)
      if (!person) return []
      const { child, ...face } = faceOf(person, today)
      return [
        {
          ...face,
          ...(child && { child: true }),
          ...(pins.has(slug) && { pin: true }),
        },
      ]
    })
})

/** The profiles a signed-in Conta may open (#3678): hers, and those of each
 * Casa she is in, by the Casa's name. `pin`: asked at each change to her.
 * `child` says only that the face is a child's: whoever holds the browser reads
 * this in any profile, and the age and the limit are not for them. */
export const openableProfiles = Effect.gen(function* () {
  const self = yield* signed
  // As who signed in: `listHouseholds` reads as the run's Dono.
  const casas = (yield* readHouseholds)
    .filter((h) => h.members.includes(self))
    .toSorted(
      (a, b) =>
        a.name.localeCompare(b.name, 'pt-BR') || a.slug.localeCompare(b.slug),
    )
  const facesOf = yield* facesAmong([self, ...casas.flatMap((h) => h.members)])
  return {
    own: facesOf([self])[0] ?? null,
    households: casas.map((h) => ({
      id: h.slug,
      name: h.name,
      faces: facesOf(h.members),
    })),
  }
})

/** As `openableProfiles`, for a browser that entered the Casa of `access`:
 * the faces of that Casa alone, and nobody's own. */
export const openableInCasa = Effect.fnUntraced(function* (
  access: HouseholdAccess,
) {
  const h = yield* sharedHousehold(access)
  const facesOf = yield* facesAmong(h.members)
  return {
    own: null,
    households: [{ id: h.slug, name: h.name, faces: facesOf(h.members) }],
  }
})
