import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { Effect } from 'effect'
import {
  accountByPerson,
  DataStore,
  ENGINE_AUTHOR,
  existingUsers,
  readAccounts,
} from '../data/DataStore.ts'
import type { PersonWriteError, WrittenBy } from '../people/actions.ts'
import { childAgeOn } from '../people/Person.ts'
import { readPersonBySlug } from '../people/people.ts'
import { AccountAccess, Run } from '../runtime/Run.ts'
import {
  engineError,
  type EngineError,
  type Environment,
} from '../runtime/EngineError.ts'
import type { Connection, Sqlite } from '../sqlite/Sqlite.ts'
import {
  addFollows,
  type FriendInvite,
  inviteFile,
  INVITES_FOLDER,
  type KeptInvite,
  readInvite,
  writeInvite,
} from './profile.ts'
import {
  blockedPairs,
  profileTarget,
  visibilityFor,
  type Viewer,
  type Visibility,
} from './visibility.ts'

// Convite de amizade (#3201, spec #3166, D27): a link of hers that makes whoever accepts it and her follow each other.
// Who accepts with a closed Perfil follows her alone, since she could neither see that follow nor undo it.
// She has one at a time, for any number of people, in her document `invites/<slug>.md`:
//
//     ---
//     token: 43 letters, 256 random bits
//     expires_on: '2026-11-27'
//     accepted:
//     - {person: beto, day: '2026-11-21'}
//     ---
//
// It works until `expires_on`, the first day it no longer does, and cancelling it deletes the document. `accepted` is
// who used it: a second accept changes nothing, so someone she stopped following does not come back by the old link.
// The token is kept because she shows the same link again; the app signs it (`frontend/src/platform/friend-invite.ts`),
// so what a backup or "Baixar meus dados" holds is not a link. No message here ever says it.
//
// Her closed Perfil, hers or the reader's hidden by an admin, a Bloqueio either way, a wrong token and an ended invite are all one answer:
// `null` to who opens it, `invite_closed` to who accepts it.

/** How many days it works. */
const VALID_DAYS = 7

/** Her invite, as Adicionar shows it. */
export interface FriendInviteState {
  /** Only an open Perfil makes one, and only while it is open does it work. */
  readonly profile: 'open' | 'closed' | 'hidden'
  readonly live: FriendInvite | null
}

/** The link someone opened: whose it is and its token. */
export interface FriendInviteLink {
  /** The slug of who invites. */
  readonly handle: string
  readonly token: string
}

/** Who invites, as the link shows her. */
export interface FriendInviter {
  readonly handle: string
  readonly name: string
}

/** The opened invite, for whoever reads it. */
export interface OpenedFriendInvite extends FriendInviter {
  /** The reader's own Perfil is closed: accepted so, only she follows. */
  readonly closed: boolean
}

export interface AcceptedFriendInvite extends FriendInviter {
  /** Whether who invites follows her too. */
  readonly mutual: boolean
  /** False when she had accepted it before: nothing changes then. */
  readonly new: boolean
}

/** The id of the Conta that is the Pessoa now, which the link is signed
 * for: whoever has the slug later has another. Server only. */
export const inviterAccount = (
  handle: string,
): Effect.Effect<string | null, EngineError, Environment> =>
  Effect.gen(function* () {
    if (!(yield* existingUsers)) return null
    return yield* readAccounts((db) => accountByPerson(db, handle)?.id ?? null)
  })

/** Her invite while it has not ended. */
const liveInvite = (slug: string) =>
  Effect.gen(function* () {
    const { today } = yield* Run
    const invite = yield* readInvite(slug)
    return invite !== null && today < invite.expiresOn ? invite : null
  })

const digest = (token: string) => createHash('sha256').update(token).digest()

const sameToken = (a: string, b: string) =>
  timingSafeEqual(digest(a), digest(b))

const plusDays = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000)
    .toISOString()
    .slice(0, 10)

/** Who makes or accepts one: an adult, by her own Conta. */
const adult = Effect.gen(function* () {
  const access = yield* AccountAccess
  if (access === null)
    return yield* engineError(
      'invalid_usage',
      'só quem entrou com a própria Conta convida ou aceita um convite',
      'no_account',
    )
  const person = yield* readPersonBySlug(access.self)
  if (childAgeOn(person.birthYear, (yield* Run).today) !== null)
    return yield* engineError(
      'invalid_usage',
      'uma criança não convida nem aceita um convite',
      'child',
    )
  return person.slug
})

const isHidden = (rule: Visibility, slug: string) =>
  rule.hiddenMark(profileTarget(slug)) !== null

const profileOf = (rule: Visibility, slug: string) => {
  if (!rule.isPublic(slug)) return 'closed'
  return isHidden(rule, slug) ? 'hidden' : 'open'
}

/** Her own invite and whether she may make one. */
export const friendInvite: Effect.Effect<
  FriendInviteState,
  EngineError,
  DataStore | Environment | Run
> = Effect.gen(function* () {
  const self = yield* adult
  const live = yield* liveInvite(self)
  return {
    profile: profileOf(yield* visibilityFor(self), self),
    live: live && { token: live.token, expiresOn: live.expiresOn },
  }
})

const profileRefusals = {
  closed: engineError(
    'invalid_usage',
    'o Perfil fechado não convida ninguém',
    'profile_closed',
  ),
  hidden: engineError(
    'invalid_usage',
    'o Perfil oculto não convida ninguém',
    'profile_hidden',
  ),
}

/** Her invite: the one that still works, or a new one for 7 days. */
export const createFriendInvite = (
  input: WrittenBy,
): Effect.Effect<
  FriendInvite,
  PersonWriteError,
  DataStore | Environment | Sqlite | Run
> =>
  Effect.gen(function* () {
    const self = yield* adult
    const profile = profileOf(yield* visibilityFor(self), self)
    if (profile !== 'open') return yield* profileRefusals[profile]
    const store = yield* DataStore
    return yield* store.transactionFiles(
      {
        author: input.author ?? ENGINE_AUTHOR,
        message: 'criar convite de amizade',
      },
      () =>
        Effect.gen(function* () {
          const live = yield* liveInvite(self)
          if (live !== null)
            return { token: live.token, expiresOn: live.expiresOn }
          const invite = {
            token: randomBytes(32).toString('base64url'),
            expiresOn: plusDays((yield* Run).today, VALID_DAYS),
          }
          yield* writeInvite(self, { ...invite, accepted: [] })
          return invite
        }),
    )
  })

/** Ends her invite now, for everyone who has the link. */
export const cancelFriendInvite = (
  input: WrittenBy,
): Effect.Effect<
  { readonly cancelled: boolean },
  PersonWriteError,
  DataStore | Environment | Sqlite | Run
> =>
  Effect.gen(function* () {
    const self = yield* adult
    const store = yield* DataStore
    return yield* store.transactionFiles(
      {
        author: input.author ?? ENGINE_AUTHOR,
        message: 'cancelar convite de amizade',
      },
      () =>
        Effect.gen(function* () {
          if ((yield* store.read(inviteFile(self))) === null)
            return { cancelled: false }
          yield* store.remove(inviteFile(self))
          return { cancelled: true }
        }),
    )
  })

/** The invite `link` opens for `viewer`, or null when it opens none: the
 * Visibilidade first, so nothing is read for a Perfil she may not see. */
const openedBy = (link: FriendInviteLink, viewer: Viewer) =>
  Effect.gen(function* () {
    if (link.handle === viewer) return null
    const rule = yield* visibilityFor(viewer)
    if (!rule.canSeeProfile(link.handle) || isHidden(rule, link.handle))
      return null
    if (viewer !== null && isHidden(rule, viewer)) return null
    const invite = yield* liveInvite(link.handle)
    if (invite === null || !sameToken(invite.token, link.token)) return null
    // Her birth year may have come after she made it.
    const { birthYear } = yield* readPersonBySlug(link.handle)
    return childAgeOn(birthYear, (yield* Run).today) === null ? invite : null
  })

const hasAccepted = (invite: KeptInvite, slug: string) =>
  invite.accepted.some((a) => a.person === slug)

/** Who invites, for whoever opens the link; null when it only opens her
 * Perfil. Changes nothing. */
export const readFriendInvite = (
  input: FriendInviteLink & { readonly viewer: Viewer },
): Effect.Effect<
  OpenedFriendInvite | null,
  EngineError,
  DataStore | Environment | Run
> =>
  Effect.gen(function* () {
    const { viewer, handle } = input
    const invite = yield* openedBy(input, viewer)
    if (invite === null || (viewer !== null && hasAccepted(invite, viewer)))
      return null
    const person = yield* readPersonBySlug(handle)
    const closed =
      viewer !== null && !(yield* readPersonBySlug(viewer)).profile.public
    return { handle, name: person.name, closed }
  })

const inviteClosed = engineError(
  'invalid_usage',
  'este convite não vale mais',
  'invite_closed',
)

/** The accept itself, inside the write: everything is read again, since she
 * may have cancelled it, closed her Perfil or blocked someone since. */
const acceptInside = (
  db: Connection | null,
  { handle, token }: FriendInviteLink,
  self: string,
) =>
  Effect.gen(function* () {
    const { today } = yield* Run
    const invite = yield* liveInvite(handle)
    const inviter = yield* readPersonBySlug(handle)
    if (
      invite === null ||
      !sameToken(invite.token, token) ||
      !inviter.profile.public ||
      (yield* blockedPairs).has(`${self}\n${handle}`)
    )
      return yield* inviteClosed
    const mutual = (yield* readPersonBySlug(self)).profile.public
    const answer = { handle, name: inviter.name, mutual }
    if (hasAccepted(invite, self)) return { ...answer, new: false }
    yield* addFollows(db, self, [handle], today)
    if (mutual) yield* addFollows(db, handle, [self], today)
    yield* writeInvite(handle, {
      ...invite,
      accepted: [...invite.accepted, { person: self, day: today }],
    })
    return { ...answer, new: true }
  })

/** She and who invites follow each other from today; with her Perfil closed,
 * only she follows. */
export const acceptFriendInvite = (
  input: FriendInviteLink & WrittenBy,
): Effect.Effect<
  AcceptedFriendInvite,
  PersonWriteError,
  DataStore | Environment | Sqlite | Run
> =>
  Effect.gen(function* () {
    const self = yield* adult
    if ((yield* openedBy(input, self)) === null) return yield* inviteClosed
    const store = yield* DataStore
    return yield* store.transactionFiles(
      {
        author: input.author ?? ENGINE_AUTHOR,
        message: `aceitar o convite de ${input.handle}`,
      },
      (db) => acceptInside(db, input, self),
    )
  })

/** Ends the invite of a Pessoa who stays but no longer has the Conta or the
 * access that made it. Inside a transaction; one taken out loses it with her
 * other documents. */
export const dropInvite = (slug: string) =>
  Effect.flatMap(DataStore, (store) => store.remove(inviteFile(slug)))

/** Her invite; one that cannot be read goes, since it lives 7 days and she can
 * make another, and it must stop no one else's deletion. */
const readOrDrop = (slug: string) =>
  readInvite(slug).pipe(
    Effect.catchIf(
      (error) => error.code === 'invalid_data',
      () =>
        Effect.gen(function* () {
          yield* dropInvite(slug)
          // Without its slug, which is made from a name.
          yield* Effect.logWarning('an invite that cannot be read was deleted')
          return null
        }),
    ),
  )

/** Takes the Pessoas out of who accepted the others' invites (#606); inside
 * the deletion's transaction. */
export const forgetAccepted = (
  slugs: ReadonlySet<string>,
): Effect.Effect<void, EngineError, DataStore> =>
  Effect.gen(function* () {
    const store = yield* DataStore
    for (const path of yield* store.list(INVITES_FOLDER)) {
      const slug = path.slice(INVITES_FOLDER.length + 1, -'.md'.length)
      const invite = slugs.has(slug) ? null : yield* readOrDrop(slug)
      const kept = invite?.accepted.filter((a) => !slugs.has(a.person)) ?? []
      if (invite !== null && kept.length !== invite.accepted.length)
        yield* writeInvite(slug, { ...invite, accepted: kept })
    }
  })
