// Finding Perfis to follow (#929, map #919). The Feed searches the public
// Perfis by name or handle and, when it is empty, suggests the Pessoas she
// shared a Sessão or a Casa with. Both read every Pessoa with her own Conta
// through `visibilityFor`, so a closed Perfil, a Bloqueio either way, an
// Oculto Perfil (for anyone but the admins) and a Pessoa without a Conta
// (a guest, a kid) never come out; nor her own Perfil, nor an e-mail.

import { Effect } from 'effect'
import { searchKey } from '../catalog/search-key.ts'
import type { DataStore } from '../data/DataStore.ts'
import { readHouseholds } from '../households/Household.ts'
import { readPersonBySlug } from '../people/people.ts'
import type { EngineServices } from '../runtime/Engine.ts'
import type { Environment } from '../runtime/Environment.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import { listSessions } from '../sessions/open.ts'
import { Sqlite, type SqliteError } from '../sqlite/Sqlite.ts'
import { claimedPeople, visibilityFor, type Viewer } from './visibility.ts'

/** How many Perfis a search gives. */
export const PROFILE_SEARCH_LIMIT = 20

/** How many Perfis the empty Feed suggests. */
export const FOLLOW_SUGGESTION_LIMIT = 8

/** The shortest search: fewer letters match too much. */
export const PROFILE_SEARCH_MIN = 2

/** A Perfil she may follow. */
export interface ProfileMatch {
  readonly handle: string
  readonly name: string
  /** Whether she follows it already. */
  readonly following: boolean
}

export interface SearchProfilesInput {
  /** Quem olha: the logged-in Pessoa, `null` for nobody. */
  readonly viewer: Viewer
  /** Part of her name or her handle; accents, case and punctuation do not
   * count. */
  readonly query: string
}

/** A Perfil she sees, named. */
interface Named {
  readonly handle: string
  readonly name: string
}

/** Every Perfil `viewer` may see but her own, by handle, with the name. */
const visibleProfiles = (viewer: Viewer) =>
  Effect.gen(function* () {
    const rule = yield* visibilityFor(viewer)
    const slugs = (yield* claimedPeople).filter(
      (slug) => slug !== viewer && rule.canSeeProfile(slug),
    )
    const people = yield* Effect.forEach(slugs, (slug) =>
      readPersonBySlug(slug).pipe(Effect.orElseSucceed(() => null)),
    )
    return people.flatMap((p): Named[] =>
      p === null ? [] : [{ handle: p.slug, name: p.name }],
    )
  })

/** Whom `viewer` follows now. */
const followedBy = (
  viewer: Viewer,
): Effect.Effect<
  ReadonlySet<string>,
  EngineError | SqliteError,
  Environment | Sqlite
> =>
  viewer === null
    ? Effect.succeed(new Set())
    : Effect.flatMap(Sqlite, (sqlite) =>
        sqlite.read((db) =>
          Effect.map(
            db.all('SELECT followed FROM follows WHERE follower = ?', viewer),
            (rows) => new Set(rows.map((row) => String(row['followed']))),
          ),
        ),
      )

/** How well `text` matches: 0 whole, 1 its start, 2 the start of a word,
 * 3 anywhere; `NO_MATCH` not at all. */
const NO_MATCH = 4
const matchOf = (text: string, key: string): number => {
  if (text === key) return 0
  if (text.startsWith(key)) return 1
  if (text.includes(` ${key}`)) return 2
  return text.includes(key) ? 3 : NO_MATCH
}

/** How well a Perfil matches, by her name or her handle. */
const rank = (person: Named, key: string): number =>
  Math.min(
    matchOf(searchKey(person.name), key),
    matchOf(searchKey(person.handle), key),
  )

const byName = (a: Named, b: Named) =>
  a.name.localeCompare(b.name, 'pt-BR') || a.handle.localeCompare(b.handle)

/** The public Perfis whose name or handle has `query`, the closest first,
 * then by name; up to `PROFILE_SEARCH_LIMIT`. Fewer than
 * `PROFILE_SEARCH_MIN` letters find none. */
export const searchProfiles = (
  input: SearchProfilesInput,
): Effect.Effect<
  readonly ProfileMatch[],
  EngineError | SqliteError,
  DataStore | Environment | Sqlite
> =>
  Effect.gen(function* () {
    const key = searchKey(input.query)
    if (key.replace(/ /g, '').length < PROFILE_SEARCH_MIN) return []
    const followed = yield* followedBy(input.viewer)
    return (yield* visibleProfiles(input.viewer))
      .flatMap((person) => {
        const r = rank(person, key)
        return r === NO_MATCH ? [] : [{ person, r }]
      })
      .toSorted((a, b) => a.r - b.r || byName(a.person, b.person))
      .slice(0, PROFILE_SEARCH_LIMIT)
      .map(({ person }) => ({
        ...person,
        following: followed.has(person.handle),
      }))
  })

export interface FollowSuggestionsInput {
  /** The logged-in Pessoa. */
  readonly viewer: string
}

/** A Perfil she shares something with. */
export interface FollowSuggestion extends Named {
  /** How many Sessões she was in with her. */
  readonly sessions: number
  /** Whether they are in a Casa together. */
  readonly household: boolean
}

/** The Perfis of the Pessoas she was a Presente with in a Sessão, or
 * shares a Casa with, that she does not follow yet: the most Sessões
 * first, then a Casa, then by name; up to `FOLLOW_SUGGESTION_LIMIT`. Only
 * the Sessões her Conta sees and the Casas she is in count. */
export const followSuggestions = (
  input: FollowSuggestionsInput,
): Effect.Effect<
  readonly FollowSuggestion[],
  EngineError | SqliteError,
  EngineServices
> =>
  Effect.gen(function* () {
    const shared = new Map<string, number>()
    for (const session of (yield* listSessions).sessions) {
      const attendees = Array.isArray(session.attendees)
        ? session.attendees.map(String)
        : []
      if (!attendees.includes(input.viewer)) continue
      for (const other of new Set(attendees))
        shared.set(other, (shared.get(other) ?? 0) + 1)
    }
    const housemates = new Set(
      (yield* readHouseholds)
        .filter((casa) => casa.members.includes(input.viewer))
        .flatMap((casa) => casa.members),
    )
    const followed = yield* followedBy(input.viewer)
    return (yield* visibleProfiles(input.viewer))
      .filter(
        (p) =>
          !followed.has(p.handle) &&
          (shared.has(p.handle) || housemates.has(p.handle)),
      )
      .map((p) => ({
        ...p,
        sessions: shared.get(p.handle) ?? 0,
        household: housemates.has(p.handle),
      }))
      .toSorted(
        (a, b) =>
          b.sessions - a.sessions ||
          Number(b.household) - Number(a.household) ||
          byName(a, b),
      )
      .slice(0, FOLLOW_SUGGESTION_LIMIT)
  })
