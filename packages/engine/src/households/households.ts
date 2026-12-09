// The Casa operations at the `makeEngine` edge (#485): create, read, list,
// rename, add and remove a member, delete. The request's Dono (`Owner`, or
// the first Dono without a login) must be a Dono and a member of the Casa:
// to anyone else the Casa does not exist (`unknown_household`). The last
// Dono member cannot leave. Deleting a Casa leaves its Sessions alone.
//
// Each write is one `DataStore` transaction, signed by the Dono who asked,
// that reads the Casa again inside the lock. Joining a Casa follows its
// members with a Conta both ways, in the same commit (#1153); leaving does
// not unfollow. No derived table: the
// recommendation reads only the Lista da Casa (`list.ts`, #502), from the
// document.

import { Effect } from 'effect'
import { authorOf, DataStore } from '../data/DataStore.ts'
import type { GitError } from '../data/git.ts'
import { casefold, personSlug, pyStrip } from '../compat/text.ts'
import { readPeople, resolvePerson } from '../people/people.ts'
import type { Person } from '../people/Person.ts'
import {
  checkPresetFields,
  type PresetFields,
} from '../recommendation/presets.ts'
import type { Environment } from '../runtime/Environment.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import { claimedSet, followAcross } from '../social/follows.ts'
import type { Connection, SqliteError } from '../sqlite/Sqlite.ts'
import { householdOffersFile } from './offers-file.ts'
import { collectionFile } from './collection-file.ts'
import {
  householdFile,
  readHouseholdFile,
  readHouseholds,
  writeHousehold,
  type Household,
} from './Household.ts'

/** A Casa as the edges show it. */
export interface HouseholdJson {
  readonly household: string
  readonly name: string
  /** Pessoa slugs, in the order they came in. */
  readonly members: readonly string[]
  readonly createdBy: string
  readonly createdOn: string
  /** What a Session started from it takes (#489): the Programa fields. */
  readonly defaults: PresetFields
  /** Its Serviços (#494): TMDB provider ids. */
  readonly services: readonly number[]
}

type WriteError = EngineError | SqliteError | GitError

/** The longest name a Casa takes. */
const NAME_MAX = 60

export const toJson = (h: Household): HouseholdJson => ({
  household: h.slug,
  name: h.name,
  members: h.members,
  createdBy: h.createdBy,
  createdOn: h.createdOn,
  defaults: h.defaults,
  services: h.services,
})

/** The request's Dono; a Pessoa who is not one manages no Casa. */
export const requester = Effect.gen(function* () {
  const person = yield* resolvePerson('dono')
  if (!person.owner)
    return yield* engineError(
      'invalid_usage',
      'só um Dono cuida de uma Casa',
      'not_owner',
    )
  return person
})

const unknown = (slug: string) =>
  engineError('unknown_household', `nenhuma Casa '${slug}'`)

/** The Casa, if the Dono is in it. */
export const visible = (slug: string, dono: Person) =>
  readHouseholdFile(slug).pipe(
    Effect.filterOrFail(
      (h): h is Household => h !== null && h.members.includes(dono.slug),
      () => unknown(slug),
    ),
  )

const nameOf = (raw: string) => {
  const name = pyStrip(raw).replace(/\s+/g, ' ')
  if (name === '')
    return Effect.fail(
      engineError(
        'invalid_usage',
        'a Casa precisa de um nome',
        'name_required',
      ),
    )
  if (name.length > NAME_MAX)
    return Effect.fail(
      engineError(
        'invalid_usage',
        `o nome da Casa vai até ${NAME_MAX} letras`,
        'name_too_long',
      ),
    )
  return Effect.succeed(name)
}

/** One commit, by the Dono, that changes the Casa she can see. */
export const change = <A>(
  slug: string,
  message: string,
  use: (
    h: Household,
    dono: Person,
    db: Connection | null,
  ) => Effect.Effect<A, EngineError | SqliteError, DataStore>,
): Effect.Effect<A, WriteError, DataStore | Run> =>
  Effect.gen(function* () {
    const dono = yield* requester
    const store = yield* DataStore
    return yield* store.transactionFiles(
      { author: authorOf(dono), message: `casa ${message} ${slug}` },
      (db) => Effect.flatMap(visible(slug, dono), (h) => use(h, dono, db)),
    )
  })

/** Slugs no Casa takes: the app's `/casas/nova` is the new-Casa form
 * (#487), so a Casa there could never open. */
const RESERVED = new Set(['nova'])

/** A slug no Casa has: from the name, with `-2`, `-3`... after it. */
const freeSlug = (name: string) =>
  Effect.gen(function* () {
    const base = personSlug(name) || 'casa'
    for (let n = 1; ; n++) {
      const slug = n === 1 ? base : `${base}-${n}`
      if (RESERVED.has(slug)) continue
      if ((yield* readHouseholdFile(slug)) === null) return slug
    }
  })

export interface CreateHouseholdInput {
  readonly name: string
  /** Pessoas besides the Dono who creates it: slug, name or alias. */
  readonly members?: readonly string[]
}

/** A new Casa, with the Dono who creates it as its first member. */
export const createHousehold = (
  input: CreateHouseholdInput,
): Effect.Effect<HouseholdJson, WriteError, DataStore | Run | Environment> =>
  Effect.gen(function* () {
    const dono = yield* requester
    const name = yield* nameOf(input.name)
    const others = yield* Effect.forEach(input.members ?? [], resolvePerson)
    const members = [...new Set([dono.slug, ...others.map((p) => p.slug)])]
    const today = (yield* Run).today
    const claimed = yield* claimedSet
    const store = yield* DataStore
    return yield* store.transactionFiles(
      { author: authorOf(dono), message: `casa criar ${name}` },
      (db) =>
        Effect.gen(function* () {
          const household: Household = {
            slug: yield* freeSlug(name),
            name,
            members,
            createdBy: dono.slug,
            createdOn: today,
            defaults: {},
            services: [],
            list: [],
            episodes: [],
            arrivals: new Map(),
            rest: new Map(),
          }
          yield* writeHousehold(household)
          yield* followAcross(db, claimed, members, members, today)
          return toJson(household)
        }),
    )
  })

/** The Casa, to a Dono in it. */
export const readHousehold = (input: {
  readonly household: string
}): Effect.Effect<HouseholdJson, EngineError, DataStore | Run> =>
  Effect.flatMap(requester, (dono) =>
    Effect.map(visible(input.household, dono), toJson),
  )

/** The Casas the Pessoa (the Dono when none) is in that the Dono is in
 * too, by name. */
export const listHouseholds = (input: {
  readonly person?: string
}): Effect.Effect<
  { readonly households: readonly HouseholdJson[] },
  EngineError,
  DataStore | Run
> =>
  Effect.gen(function* () {
    const dono = yield* requester
    const person =
      input.person === undefined ? dono : yield* resolvePerson(input.person)
    const households = (yield* readHouseholds)
      .filter(
        (h) => h.members.includes(dono.slug) && h.members.includes(person.slug),
      )
      .sort(
        (a, b) =>
          casefold(a.name).localeCompare(casefold(b.name)) ||
          a.slug.localeCompare(b.slug),
      )
    return { households: households.map(toJson) }
  })

export const renameHousehold = (input: {
  readonly household: string
  readonly name: string
}): Effect.Effect<HouseholdJson, WriteError, DataStore | Run> =>
  change(input.household, 'renomear', (h) =>
    Effect.gen(function* () {
      const renamed = { ...h, name: yield* nameOf(input.name) }
      yield* writeHousehold(renamed)
      return toJson(renamed)
    }),
  )

export interface MemberInput {
  readonly household: string
  /** Slug, name or alias. */
  readonly person: string
}

/** Puts the Pessoa in the Casa; one already in it changes nothing. She
 * and every other member with a Conta follow each other (#1153). */
export const addHouseholdMember = (
  input: MemberInput,
): Effect.Effect<HouseholdJson, WriteError, DataStore | Run | Environment> =>
  Effect.gen(function* () {
    const today = (yield* Run).today
    const claimed = yield* claimedSet
    return yield* change(
      input.household,
      `pôr ${input.person} em`,
      (h, _, db) =>
        Effect.gen(function* () {
          const person = yield* resolvePerson(input.person)
          if (h.members.includes(person.slug)) return toJson(h)
          const added = { ...h, members: [...h.members, person.slug] }
          yield* writeHousehold(added)
          yield* followAcross(db, claimed, [person.slug], added.members, today)
          return toJson(added)
        }),
    )
  })

/** Takes the Pessoa out of the Casa; the last Dono member stays. */
export const removeHouseholdMember = (
  input: MemberInput,
): Effect.Effect<HouseholdJson, WriteError, DataStore | Run> =>
  change(input.household, `tirar ${input.person} de`, (h) =>
    Effect.gen(function* () {
      const person = yield* resolvePerson(input.person)
      if (!h.members.includes(person.slug))
        return yield* engineError(
          'invalid_usage',
          `${person.name} não está em "${h.name}"`,
          'not_member',
        )
      const members = h.members.filter((m) => m !== person.slug)
      const owners = new Set(
        (yield* readPeople).filter((p) => p.owner).map((p) => p.slug),
      )
      if (!members.some((m) => owners.has(m)))
        return yield* engineError(
          'invalid_usage',
          `${person.name} é o último Dono de "${h.name}": ponha outro Dono antes`,
          'last_owner',
        )
      const removed = { ...h, members }
      yield* writeHousehold(removed)
      return toJson(removed)
    }),
  )

/** Sets the Casa's defaults (#489), all of them: a field left out is no
 * longer a default. Checked as a request would be. */
export const setHouseholdDefaults = (input: {
  readonly household: string
  readonly defaults: PresetFields
}): Effect.Effect<HouseholdJson, WriteError, DataStore | Run | Environment> =>
  Effect.gen(function* () {
    const defaults = yield* checkPresetFields(input.defaults, (why) =>
      engineError('invalid_usage', `padrões da Casa: ${why}`),
    )
    return yield* change(input.household, 'padrões de', (h) =>
      Effect.gen(function* () {
        const changed = { ...h, defaults }
        yield* writeHousehold(changed)
        return toJson(changed)
      }),
    )
  })

/** The Casa a request names, by slug or by name, as the request's Dono
 * sees it: one she is not in does not exist to her. */
export const requestedHousehold = (
  named: string,
): Effect.Effect<Household, EngineError, DataStore | Run> =>
  Effect.gen(function* () {
    const dono = yield* requester
    const bySlug = yield* readHouseholdFile(named)
    if (bySlug !== null && bySlug.members.includes(dono.slug)) return bySlug
    const wanted = casefold(pyStrip(named))
    const byName = (yield* readHouseholds).find(
      (h) => h.members.includes(dono.slug) && casefold(h.name) === wanted,
    )
    return byName ?? (yield* unknown(named))
  })

/** What a Session says of its Casa (#489): the name, to a Dono in it;
 * `deleted` when the Casa is gone. To anyone else, no name. */
export interface SessionHousehold {
  readonly household: string
  readonly name: string | null
  readonly deleted: boolean
}

export const sessionHousehold = (
  slug: string,
  viewer: string | null,
): Effect.Effect<SessionHousehold, EngineError, DataStore> =>
  Effect.map(readHouseholdFile(slug), (h) => ({
    household: slug,
    name:
      h !== null && viewer !== null && h.members.includes(viewer)
        ? h.name
        : null,
    deleted: h === null,
  }))

/** Deletes the Casa's document. Its Sessions stay, with a `casa` slug
 * that no longer finds one. */
export const deleteHousehold = (input: {
  readonly household: string
}): Effect.Effect<
  { readonly household: string },
  WriteError,
  DataStore | Run
> =>
  change(input.household, 'excluir', (h) =>
    Effect.gen(function* () {
      const store = yield* DataStore
      yield* store.remove(householdFile(h.slug))
      yield* store.remove(collectionFile(h.slug))
      yield* store.remove(householdOffersFile(h.slug))
      return { household: h.slug }
    }),
  )
