// The Perfil (#591, map #459, ADR 0012): what anyone may read of a Pessoa
// with her own Conta, at `/u/<handle>`, and the switch she turns it off
// with on Meu gosto. The Perfil has her name, the day her Conta was made
// and how many public Diário entries and Listas she has, whom she follows
// and who follows her, her Favoritos (#1174) and, with her switch on, how
// many films she watched (#1677, `watched.ts`); the e-mail and the rest of
// her taste never. Not public, not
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
import { history } from './history.ts'
import { profileWatchedMarks } from './watched.ts'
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
  /** Only for her: "Mostrar meu Histórico no Perfil" (#1743). */
  readonly showHistory?: boolean
  /** What the Perfil lists, as many as the viewer may see: the Diário
   * (#592), the Listas (#595), follows (#597) and the films of "Já viu"
   * (#1677, zero with her switch off). */
  readonly counts: {
    readonly diary: number
    readonly lists: number
    readonly followers: number
    readonly following: number
    readonly watched: number
    /** The watches of her Histórico (#1743), zero with her switch off. */
    readonly history: number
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
      ...(input.viewer === person.slug && {
        showHistory: person.profile.showHistory,
      }),
      counts: {
        diary: yield* visibleDiaryCount(person.slug, rule.canSee),
        lists: yield* visibleListCount(person.slug, rule),
        ...follows,
        watched: (yield* profileWatchedMarks(rule, person.slug)).length,
        history: (yield* history({
          person: person.slug,
          viewer: input.viewer,
          ...(input.as !== undefined && { as: input.as }),
          limit: 1,
        })).total,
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
          profile: { ...person.profile, public: input.public },
        })
        return { ...result, new: true }
      }),
  )

export interface SetShowHistoryInput extends WrittenBy {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  /** "Mostrar meu Histórico no Perfil". */
  readonly show: boolean
}

export interface SetShowHistoryResult {
  readonly person: string
  readonly show: boolean
  /** The file changed. */
  readonly new: boolean
}

/** "Mostrar meu Histórico no Perfil" (#1743; the "Já viu" switch of
 * #1677): off, no one else sees her Histórico, imports and Diário
 * included, nor her watched marks, on the Perfil or in the Feed; the
 * Perfil stays open with her Listas and the rest. Only her own Conta does
 * it, like the Perfil's switch. */
export const setShowHistory = (
  input: SetShowHistoryInput,
): Effect.Effect<SetShowHistoryResult, PersonWriteError, PersonServices> =>
  writePerson(
    input,
    `pessoa perfil ${input.person}: ${input.show ? 'mostra' : 'esconde'} o Histórico`,
    (db) =>
      Effect.gen(function* () {
        const person = yield* resolvePerson(input.person)
        const access = yield* AccountAccess
        if (access !== null && access.self !== person.slug)
          return yield* engineError(
            'invalid_usage',
            'só a própria Pessoa decide se mostra o Histórico',
            'not_self',
          )
        const result = { person: person.slug, show: input.show }
        if (person.profile.showHistory === input.show)
          return { ...result, new: false }
        yield* savePersonAndSync(db, {
          ...person,
          profile: { ...person.profile, showHistory: input.show },
        })
        return { ...result, new: true }
      }),
  )
