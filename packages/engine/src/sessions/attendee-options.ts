// Quem vai assistir (#1156, map #1151): what Nova Sessão offers the Dono
// as Presentes, in one read. The chips are the members of a Casa of hers;
// anyone else comes from a list: the Pessoas she follows (each with her own
// Conta and a Perfil she may see) and the Pessoas without a Conta she
// keeps. The rule is `readVisiblePeople`'s (#516), widened only by her
// Casas and whom she follows: nobody else is ever named. A Session takes a
// Presente from this same set (`seeAttendeeOptions`).

import { Effect } from 'effect'
import { casefold } from '../compat/text.ts'
import type { DataStore } from '../data/DataStore.ts'
import { readHouseholds } from '../households/Household.ts'
import {
  readPeople,
  readVisiblePeople,
  resolvePerson,
} from '../people/people.ts'
import { AccountAccess } from '../runtime/AccountAccess.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import type { Environment } from '../runtime/Environment.ts'
import { followedBy } from '../social/follows.ts'
import { claimedPeople } from '../social/visibility.ts'
import { listSessions } from './open.ts'

/** A Pessoa to choose, by name. */
export interface AttendeeOption {
  readonly person: string
  readonly name: string
}

/** A Casa of the Dono, with its members in the Casa's order. */
export interface AttendeeHousehold {
  readonly household: string
  readonly name: string
  readonly members: readonly AttendeeOption[]
}

export interface AttendeeOptions {
  /** The Dono herself. */
  readonly owner: AttendeeOption
  /** The Casa of her last Session that had one she is still in, by slug;
   * null without one. */
  readonly lastHousehold: string | null
  /** Her Casas, by name. */
  readonly households: readonly AttendeeHousehold[]
  /** Whom she follows and the Pessoas without a Conta she keeps, by name,
   * without herself; `account` says the Pessoa has a Conta of her own. */
  readonly others: ReadonlyArray<AttendeeOption & { readonly account: boolean }>
}

const byName = (
  a: { readonly name: string; readonly person?: string },
  b: { readonly name: string; readonly person?: string },
) =>
  casefold(a.name).localeCompare(casefold(b.name)) ||
  (a.person ?? '').localeCompare(b.person ?? '')

/** The Dono's Casas and whom she follows, by slug. */
const circle = (owner: string) =>
  Effect.gen(function* () {
    const households = (yield* readHouseholds).filter((h) =>
      h.members.includes(owner),
    )
    return { households, followed: yield* followedBy(owner) }
  })

/** The Casa of the latest Session the Dono was in that started from one
 * of `mine`. */
const lastHouseholdOf = (owner: string, mine: ReadonlySet<string>) =>
  Effect.map(listSessions, ({ sessions }) => {
    const last = sessions.find(
      (s) =>
        s.household !== null &&
        mine.has(s.household.household) &&
        Array.isArray(s.attendees) &&
        s.attendees.includes(owner),
    )
    return last?.household?.household ?? null
  })

/** What "Quem vai assistir?" offers the request's Dono. */
export const attendeeOptions = Effect.gen(function* () {
  const dono = yield* resolvePerson('dono')
  const { households, followed } = yield* circle(dono.slug)
  const names = new Map((yield* readPeople).map((p) => [p.slug, p.name]))
  const option = (person: string): AttendeeOption => ({
    person,
    name: names.get(person) ?? person,
  })
  const claimed = new Set(yield* claimedPeople)
  const kept = (yield* readVisiblePeople)
    .map((p) => p.slug)
    .filter((slug) => !claimed.has(slug))
  const others = [...new Set([...followed, ...kept])]
    .filter((slug) => slug !== dono.slug && names.has(slug))
    .map((slug) => ({ ...option(slug), account: claimed.has(slug) }))
    .sort(byName)
  const result: AttendeeOptions = {
    owner: option(dono.slug),
    lastHousehold: yield* lastHouseholdOf(
      dono.slug,
      new Set(households.map((h) => h.slug)),
    ),
    households: households
      .map((h) => ({
        household: h.slug,
        name: h.name,
        members: h.members.map(option),
      }))
      .sort((a, b) => byName(a, b) || a.household.localeCompare(b.household)),
    others,
  }
  return result
})

/** The request's Conta sees, for this run, whom its Dono may call as a
 * Presente: the members of her Casas and whom she follows. A request that
 * sees everything already does. */
export const seeAttendeeOptions: Effect.Effect<
  void,
  EngineError,
  DataStore | Environment
> = Effect.gen(function* () {
  const access = yield* AccountAccess
  if (access === null || access.self === '') return
  const { households, followed } = yield* circle(access.self)
  for (const person of [...households.flatMap((h) => h.members), ...followed])
    access.people.add(person)
})
