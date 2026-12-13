// The Perfil (#591, map #459, ADR 0012): what anyone may read of a Pessoa
// with her own Conta, at `/u/<handle>`, and the switch she turns it off
// with on Meu gosto. The Perfil has her name, the day her Conta was made
// and how many public Diário entries and Listas she has, whom she follows
// and who follows her, and her Favoritos (#1174); the e-mail and the rest
// of her taste never. Not public, not
// claimed or not there: all answer `not_found`, so a handle tells nothing.

import { Effect } from 'effect'
import { accountByPerson, readAccounts } from '../data/accounts.ts'
import type { DataStore } from '../data/DataStore.ts'
import {
  savePersonAndSync,
  writePerson,
  type PersonServices,
  type PersonWriteError,
  type WrittenBy,
} from '../people/actions.ts'
import { favoritesOf, type FavoriteJson } from '../people/favorites.ts'
import { readPersonBySlug, resolvePerson } from '../people/people.ts'
import { existingUsers } from '../people/visibility.ts'
import { AccountAccess } from '../runtime/AccountAccess.ts'
import type { Environment } from '../runtime/Environment.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { visibleDiaryCount } from './diary.ts'
import { visibleListCount } from './lists.ts'
import { Sqlite, type SqliteError } from '../sqlite/Sqlite.ts'
import { followCounts } from './follows.ts'
import {
  hiddenNotice,
  profileTarget,
  visibilityFor,
  type HiddenNotice,
  type Viewer,
  type ViewAs,
} from './visibility.ts'

export interface PublicProfileInput {
  /** Her slug. */
  readonly handle: string
  /** Quem olha: the logged-in Pessoa, `null` for nobody. */
  readonly viewer: Viewer
  /** As one of her followers (#1683, "Como os outros me veem"); herself
   * when absent. Her closed or hidden Perfil is then `not_found`. */
  readonly as?: ViewAs
}

export interface PublicProfile {
  readonly handle: string
  readonly name: string
  /** The day her Conta was made. */
  readonly memberSince: string
  /** `false` only for her: a closed Perfil is seen by no one else. */
  readonly public: boolean
  /** What the Perfil lists, as many as the viewer may see: the Diário
   * (#592) and follows (#597); Listas (#595) fill theirs, until then zero. */
  readonly counts: {
    readonly diary: number
    readonly lists: number
    readonly followers: number
    readonly following: number
  }
  /** Her Favoritos (#660), up to 4, in her order: public with the Perfil
   * (#1174). */
  readonly favorites: readonly FavoriteJson[]
  /** Only when an admin hid her Perfil (#603), which only she and the
   * admins then see: the notice. */
  readonly hidden?: HiddenNotice
}

const notFound = (handle: string) =>
  engineError('not_found', `nenhum Perfil se chama '${handle}'`)

/** Her Conta, by her slug; none before users.sqlite. */
const accountOf = (handle: string) =>
  Effect.gen(function* () {
    if (!(yield* existingUsers)) return null
    return yield* readAccounts((db) => accountByPerson(db, handle))
  })

/** The Perfil `viewer` may see at `handle`. */
export const publicProfile = (
  input: PublicProfileInput,
): Effect.Effect<
  PublicProfile,
  EngineError | SqliteError,
  DataStore | Environment | Sqlite
> =>
  Effect.gen(function* () {
    const account = yield* accountOf(input.handle)
    if (account === null) return yield* notFound(input.handle)
    const person = yield* readPersonBySlug(account.person).pipe(
      Effect.orElseSucceed(() => null),
    )
    const rule = yield* visibilityFor(input.viewer, input.as)
    if (person === null || !rule.canSeeProfile(person.slug))
      return yield* notFound(input.handle)
    const follows = yield* followCounts(rule, person.slug)
    return {
      ...hiddenNotice(rule, profileTarget(person.slug)),
      handle: person.slug,
      name: person.name,
      memberSince: account.createdOn,
      public: person.profile.public,
      counts: {
        diary: yield* visibleDiaryCount(person.slug, rule.canSee),
        lists: yield* visibleListCount(person.slug, rule),
        ...follows,
      },
      favorites: yield* (yield* Sqlite).read((db) =>
        favoritesOf(db, person.slug),
      ),
    }
  })

export interface SetProfilePublicInput extends WrittenBy {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  readonly public: boolean
}

export interface SetProfilePublicResult {
  readonly person: string
  readonly public: boolean
  /** The file changed. */
  readonly new: boolean
}

/** Opens or closes her Perfil. Only her own Conta does it: a keeper never
 * makes a Pessoa public, nor hides her. Without a Conta (a script), as
 * asked. */
export const setProfilePublic = (
  input: SetProfilePublicInput,
): Effect.Effect<SetProfilePublicResult, PersonWriteError, PersonServices> =>
  writePerson(
    input,
    `pessoa perfil ${input.person}: ${input.public ? 'público' : 'fechado'}`,
    (db) =>
      Effect.gen(function* () {
        const person = yield* resolvePerson(input.person)
        const access = yield* AccountAccess
        if (access !== null && access.self !== person.slug)
          return yield* engineError(
            'invalid_usage',
            'só a própria Pessoa abre ou fecha o Perfil dela',
            'not_self',
          )
        const result = { person: person.slug, public: input.public }
        if (person.profile.public === input.public)
          return { ...result, new: false }
        yield* savePersonAndSync(db, {
          ...person,
          profile: { public: input.public },
        })
        return { ...result, new: true }
      }),
  )
