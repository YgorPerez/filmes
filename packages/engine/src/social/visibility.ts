// Who sees what on the public side (#591, map #459, ADR 0012): the one rule
// every social read asks. A Pessoa is public when she has her own Conta
// (`self`) and has not turned her Perfil off; a guest, a kid and any Pessoa
// without a Conta never are, whatever a keeper does. A social item (a Diário
// entry, a Lista, a follow, a Comentário público) is seen by its author
// always, and by anyone else only when its author is public, the item is
// public and it is not Oculto. Each step is a barrier in `BARRIERS`: the
// Bloqueio of the moderation ticket (#603) joins them there, and so does the
// admins' view of what is Oculto.

import { Effect } from 'effect'
import { readAccounts } from '../data/accounts.ts'
import type { DataStore } from '../data/DataStore.ts'
import { readPersonBySlug } from '../people/people.ts'
import type { Person } from '../people/Person.ts'
import { existingUsers } from '../people/visibility.ts'
import type { Environment } from '../runtime/Environment.ts'
import type { EngineError } from '../runtime/EngineError.ts'

/** Quem olha [viewer]: her own Pessoa (`self`), or `null` for nobody
 * logged in. */
export type Viewer = string | null

/** Item social [social item]: what a social read may show. */
export interface SocialItem {
  /** The Pessoa who wrote it, the `self` of her Conta. */
  readonly owner: string
  readonly visibility: 'public' | 'private'
  /** Oculto by an admin (#603). */
  readonly hidden: boolean
  /** Its target, `<kind>:<id>` (`targets.ts`), when it has one. */
  readonly target?: string
}

/** The rule for one viewer, loaded once per request. */
export interface Visibility {
  readonly viewer: Viewer
  /** Whether the Pessoa's Perfil is public. */
  readonly isPublic: (person: string) => boolean
  /** Whether the viewer may see the item. */
  readonly canSee: (item: SocialItem) => boolean
}

/** Something that keeps a viewer who is not the author from an item. */
type Barrier = (
  rule: Pick<Visibility, 'viewer' | 'isPublic'>,
  item: SocialItem,
) => boolean

const BARRIERS: readonly Barrier[] = [
  (rule, item) => !rule.isPublic(item.owner),
  (_, item) => item.visibility === 'private',
  (_, item) => item.hidden,
]

/** The Pessoas with their own Conta, by slug; none before users.sqlite. */
const claimedPeople: Effect.Effect<
  readonly string[],
  EngineError,
  Environment
> = Effect.gen(function* () {
  if (!(yield* existingUsers)) return []
  return yield* readAccounts((db) =>
    db
      .prepare('SELECT person FROM accounts ORDER BY person')
      .all()
      .map((row) => String(row['person'])),
  )
})

/** Her file, or `null` when the Conta's Pessoa is gone. */
const personOrNull = (slug: string) =>
  readPersonBySlug(slug).pipe(Effect.orElseSucceed(() => null))

/** Whether a claimed Pessoa keeps her Perfil open. */
const open = (person: Person | null): person is Person =>
  person !== null && person.profile.public

/** The slugs of every public Perfil. */
const publicPeople = Effect.gen(function* () {
  const people = yield* Effect.forEach(yield* claimedPeople, personOrNull)
  return new Set(people.filter(open).map((p) => p.slug))
})

/** The rule for `viewer`, over the Perfis public now. */
export const visibilityFor = (
  viewer: Viewer,
): Effect.Effect<Visibility, EngineError, DataStore | Environment> =>
  Effect.map(publicPeople, (open) => {
    const isPublic = (person: string) => open.has(person)
    const rule = { viewer, isPublic }
    return {
      ...rule,
      canSee: (item) =>
        item.owner === viewer ||
        !BARRIERS.some((barrier) => barrier(rule, item)),
    }
  })

/** Whether the Pessoa has a public Perfil: her own Conta, and not turned
 * off. */
export const isPublic = (
  person: string,
): Effect.Effect<boolean, EngineError, DataStore | Environment> =>
  Effect.map(visibilityFor(null), (rule) => rule.isPublic(person))

/** Whether `viewer` may see `item`. A read of many items loads the rule
 * once, with `visibilityFor`. */
export const canSee = (
  viewer: Viewer,
  item: SocialItem,
): Effect.Effect<boolean, EngineError, DataStore | Environment> =>
  Effect.map(visibilityFor(viewer), (rule) => rule.canSee(item))
