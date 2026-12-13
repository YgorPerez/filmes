// The one-off of map #1151 (#1152, the owner's decision of 2026-12-08), run
// once on the data of that day, in three parts:
//
//   openEveryProfile   every Pessoa with her own Conta has a public Perfil
//   everyoneFollows    each of them follows every other, but for a pair
//                      with a Bloqueio either way; a follow she already
//                      had keeps its `since`
//   trimKeepers        one Conta stops keeping every Pessoa outside the
//                      Casas its own Pessoa is in that another Conta also
//                      has Acesso to
//
// Each one counts what it would change and, with `apply`, writes it: the
// documents in one store transaction (one row of `changes`, or one commit),
// the Acessos in one transaction of users.sqlite. A second run finds
// nothing to change and writes nothing. The outcome is counts only: never a
// name, a slug or an e-mail (`frontend/scripts/data-store.ts` prints it).

import { Effect } from 'effect'
import {
  accountByPerson,
  readAccounts,
  writeAccounts,
} from '../data/accounts.ts'
import { DataStore, ENGINE_AUTHOR } from '../data/DataStore.ts'
import { readHouseholds } from '../households/Household.ts'
import { savePersonAndSync } from '../people/actions.ts'
import { readPersonBySlug } from '../people/people.ts'
import { existingUsers } from '../people/visibility.ts'
import { engineError } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import { readFollows, writeFollows, type Follow } from './follows.ts'
import { blockedPairs } from './moderation-data.ts'

export interface OneOffInput {
  /** Writes the change; without it, only counts. */
  readonly apply?: boolean
}

/** The Pessoas that are a Conta's own (`self`), by slug, whose file is
 * there; none before users.sqlite. */
const ownPeople = Effect.gen(function* () {
  if (!(yield* existingUsers)) return []
  const slugs = yield* readAccounts((db) =>
    db
      .prepare('SELECT person FROM accounts ORDER BY person')
      .all()
      .map((row) => String(row['person'])),
  )
  const people = yield* Effect.forEach(slugs, (slug) =>
    readPersonBySlug(slug).pipe(Effect.orElseSucceed(() => null)),
  )
  return people.filter((person) => person !== null)
})

// --- 1. every Perfil public --------------------------------------------------

export interface ProfilesOpened {
  readonly applied: boolean
  /** The Pessoas with their own Conta. */
  readonly profiles: number
  /** How many had the Perfil closed: what the apply opens. */
  readonly closed: number
}

/** Opens the Perfil of every Pessoa with her own Conta. */
export const openEveryProfile = (input: OneOffInput = {}) =>
  Effect.gen(function* () {
    const store = yield* DataStore
    const apply = input.apply === true
    const count = Effect.gen(function* () {
      const people = yield* ownPeople
      return {
        profiles: people.length,
        closed: people.filter((person) => !person.profile.public),
      }
    })
    const before = yield* count
    if (!apply || before.closed.length === 0)
      return {
        applied: apply,
        profiles: before.profiles,
        closed: before.closed.length,
      } satisfies ProfilesOpened
    return yield* store.transactionFiles(
      { author: ENGINE_AUTHOR, message: 'ops: todo Perfil público (#1152)' },
      (db) =>
        Effect.gen(function* () {
          // Read again inside the write: what the app wrote since stays.
          const now = yield* count
          yield* Effect.forEach(
            now.closed,
            (person) =>
              savePersonAndSync(db, {
                ...person,
                profile: { ...person.profile, public: true },
              }),
            { discard: true },
          )
          return {
            applied: true,
            profiles: now.profiles,
            closed: now.closed.length,
          } satisfies ProfilesOpened
        }),
    )
  })

// --- 2. everyone follows everyone --------------------------------------------

export interface EveryoneFollowed {
  readonly applied: boolean
  /** The Pessoas with their own Conta. */
  readonly profiles: number
  /** The ordered pairs that may follow: all but those with a Bloqueio. */
  readonly pairs: number
  /** Pairs a Bloqueio, either way, leaves out. */
  readonly blocked: number
  /** Follows that were already there, kept with their `since`. */
  readonly existing: number
  /** Follows missing: what the apply adds, from today. */
  readonly added: number
  /** Documents the apply writes. */
  readonly documents: number
}

/** What each follower's document becomes, and the counts. */
const followPlan = Effect.gen(function* () {
  const today = (yield* Run).today
  const slugs = (yield* ownPeople).map((person) => person.slug)
  const blocks = yield* blockedPairs
  const counts = { pairs: 0, blocked: 0, existing: 0, added: 0 }
  const writes: { slug: string; follows: readonly Follow[] }[] = []
  for (const slug of slugs) {
    const follows = yield* readFollows(slug)
    const has = new Set(follows.map((f) => f.person))
    const missing: Follow[] = []
    for (const other of slugs) {
      if (other === slug) continue
      if (blocks.has(`${slug}\n${other}`)) counts.blocked += 1
      else {
        counts.pairs += 1
        if (has.has(other)) counts.existing += 1
        else missing.push({ person: other, since: today })
      }
    }
    counts.added += missing.length
    if (missing.length > 0)
      writes.push({ slug, follows: [...follows, ...missing] })
  }
  return { profiles: slugs.length, counts, writes }
})

/** Every Pessoa with her own Conta follows every other. */
export const everyoneFollows = (input: OneOffInput = {}) =>
  Effect.gen(function* () {
    const store = yield* DataStore
    const apply = input.apply === true
    const result = (plan: Effect.Success<typeof followPlan>) =>
      ({
        applied: apply,
        profiles: plan.profiles,
        ...plan.counts,
        documents: plan.writes.length,
      }) satisfies EveryoneFollowed
    const before = yield* followPlan
    if (!apply || before.writes.length === 0) return result(before)
    return yield* store.transactionFiles(
      { author: ENGINE_AUTHOR, message: 'ops: todos seguem todos (#1152)' },
      (db) =>
        Effect.gen(function* () {
          const plan = yield* followPlan
          yield* Effect.forEach(
            plan.writes,
            (write) => writeFollows(db, write.slug, write.follows),
            { discard: true },
          )
          return result(plan)
        }),
    )
  })

// --- 3. one Conta's keepers --------------------------------------------------

export interface TrimKeepersInput extends OneOffInput {
  /** The Conta, by the slug of its own Pessoa. */
  readonly account: string
}

export interface KeepersTrimmed {
  readonly applied: boolean
  /** The Pessoas the Conta keeps. */
  readonly kept: number
  /** Of them, those in a Casa of its own Pessoa: they stay. */
  readonly inHousehold: number
  /** Outside its Casas with no other Conta's Acesso: they stay, so no
   * Pessoa is left without one. */
  readonly onlyAccess: number
  /** Outside its Casas and with another Conta's Acesso: what the apply
   * drops. */
  readonly dropped: number
}

/** The Conta stops keeping whom it does not watch with and someone else
 * looks after. */
export const trimKeepers = (input: TrimKeepersInput) =>
  Effect.gen(function* () {
    const apply = input.apply === true
    const unknown = engineError(
      'invalid_usage',
      'nenhuma Conta é dessa Pessoa',
      'no_account',
    )
    if (!(yield* existingUsers)) return yield* unknown
    const home = new Set(
      (yield* readHouseholds)
        .filter((household) => household.members.includes(input.account))
        .flatMap((household) => household.members),
    )
    const trim = (db: Parameters<typeof accountByPerson>[0]) => {
      const account = accountByPerson(db, input.account)
      if (account === null) return null
      const kept = db
        .prepare(
          `SELECT person, EXISTS (
             SELECT 1 FROM person_access other
             WHERE other.person = pa.person AND other.account <> pa.account
           ) AS shared
           FROM person_access pa WHERE account = ? AND role = 'keeper'`,
        )
        .all(account.id)
        .map((row) => ({
          person: String(row['person']),
          shared: Number(row['shared']) === 1,
        }))
      const outside = kept.filter((row) => !home.has(row.person))
      const drop = outside.filter((row) => row.shared)
      if (apply) {
        const remove = db.prepare(
          `DELETE FROM person_access WHERE person = ? AND account = ? AND role = 'keeper'`,
        )
        for (const row of drop) remove.run(row.person, account.id)
      }
      return {
        applied: apply,
        kept: kept.length,
        inHousehold: kept.length - outside.length,
        onlyAccess: outside.length - drop.length,
        dropped: drop.length,
      } satisfies KeepersTrimmed
    }
    const result = yield* apply ? writeAccounts(trim) : readAccounts(trim)
    return result ?? (yield* unknown)
  })
