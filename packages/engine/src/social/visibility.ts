// Who sees what on the public side (#591, map #459, ADR 0012): the one rule
// every social read asks. A Pessoa is public when she has her own Conta
// (`self`) and has not turned her Perfil off; a guest, a kid and any Pessoa
// without a Conta never are, whatever a keeper does. A social item (a Diário
// entry, a Lista, a follow, a Comentário público) is seen by its author
// always, and by anyone else only when its author is public, the item is
// public and it is not Oculto. Each step is a barrier in `BARRIERS`. A
// Bloqueio (#603) keeps the two Pessoas from each other's items both ways;
// an admin passes the Oculto barrier (the item's own mark, the target's in
// `moderation/hidden.md`, or her whole Perfil hidden), never the others.

import { Effect } from 'effect'
import { readAccounts } from '../data/accounts.ts'
import type { DataStore } from '../data/DataStore.ts'
import { readPersonBySlug } from '../people/people.ts'
import type { Person } from '../people/Person.ts'
import { existingUsers } from '../people/visibility.ts'
import type { Environment } from '../runtime/Environment.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import { blockedPairs, readHidden, type HiddenMark } from './moderation-data.ts'

/** Quem olha [viewer]: her own Pessoa (`self`), or `null` for nobody
 * logged in. */
export type Viewer = string | null

/** How the viewer looks (#1683, map #1676): as herself, or, on her own
 * Perfil, as someone who follows her and is not her ("Como os outros me
 * veem"). A flag on the rule, never another Pessoa's identity: the author's
 * own view and the admin's pass over the Oculto are dropped, and a section
 * that shows only to her followers shows. */
export type ViewAs = 'self' | 'follower'

/** Item social [social item]: what a social read may show. */
export interface SocialItem {
  /** The Pessoa who wrote it, the `self` of her Conta. */
  readonly owner: string
  readonly visibility: 'public' | 'private'
  /** Oculto by its own mark. */
  readonly hidden: boolean
  /** Its target, `<kind>:<id>` (`targets.ts`), when an admin may hide it
   * (#603). */
  readonly target?: string
}

/** The target of her Perfil. */
export const profileTarget = (slug: string) => `profile:${slug}`

/** The rule for one viewer, loaded once per request. */
export interface Visibility {
  readonly viewer: Viewer
  /** Whether the viewer looks as one of her followers (`ViewAs`). */
  readonly asFollower: boolean
  /** Whether the Pessoa's Perfil is public. */
  readonly isPublic: (person: string) => boolean
  /** Whether the viewer is an admin, who sees what is Oculto. */
  readonly admin: boolean
  /** Whether the viewer may see the item. */
  readonly canSee: (item: SocialItem) => boolean
  /** Whether the viewer may see the Perfil at `slug` (and so her items). */
  readonly canSeeProfile: (slug: string) => boolean
  /** The Oculto mark on a target, for the notice its author and the admins
   * see; `null` when it is not hidden. */
  readonly hiddenMark: (target: string) => HiddenMark | null
}

type Rule = Pick<Visibility, 'viewer' | 'isPublic' | 'admin' | 'hiddenMark'> & {
  /** Whether a Bloqueio stands between the two, either way. */
  readonly blocked: (a: string, b: string) => boolean
}

/** Something that keeps a viewer who is not the author from an item. */
type Barrier = (rule: Rule, item: SocialItem) => boolean

const isHidden = (rule: Rule, item: SocialItem) =>
  item.hidden ||
  (item.target !== undefined && rule.hiddenMark(item.target) !== null) ||
  rule.hiddenMark(profileTarget(item.owner)) !== null

const BARRIERS: readonly Barrier[] = [
  (rule, item) => !rule.isPublic(item.owner),
  (_, item) => item.visibility === 'private',
  (rule, item) => rule.viewer !== null && rule.blocked(rule.viewer, item.owner),
  (rule, item) => !rule.admin && isHidden(rule, item),
]

/** The Pessoas with their own Conta, by slug; none before users.sqlite. */
export const claimedPeople: Effect.Effect<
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

/** The Oculto notice its author and the admins see. */
export interface HiddenNotice {
  readonly on: string
  readonly reason: string
}

/** `{ hidden }` when the target is Oculto, to spread into what the edges
 * show; only the author and the admins see an Oculto item at all. */
export const hiddenNotice = (
  rule: Visibility,
  target: string,
): { readonly hidden?: HiddenNotice } => {
  const mark = rule.hiddenMark(target)
  return mark === null ? {} : { hidden: { on: mark.on, reason: mark.reason } }
}

/** The rule for `viewer`, over the Perfis public now, the Bloqueios and
 * what the admins hid. `as: 'follower'` reads as one of her followers
 * (`ViewAs`): she is no author of anything and no admin. */
export const visibilityFor = (
  viewer: Viewer,
  as: ViewAs = 'self',
): Effect.Effect<Visibility, EngineError, DataStore | Environment> =>
  Effect.gen(function* () {
    const open = yield* publicPeople
    const pairs = yield* blockedPairs
    const hidden = yield* readHidden
    const asFollower = as === 'follower'
    const admin =
      !asFollower &&
      viewer !== null &&
      ((yield* personOrNull(viewer))?.admin ?? false)
    const rule: Rule = {
      viewer,
      admin,
      isPublic: (person) => open.has(person),
      hiddenMark: (target) => hidden.get(target) ?? null,
      blocked: (a, b) => pairs.has(`${a}\n${b}`),
    }
    const canSee = (item: SocialItem) =>
      (!asFollower && item.owner === viewer) ||
      !BARRIERS.some((barrier) => barrier(rule, item))
    return {
      viewer,
      asFollower,
      admin,
      isPublic: rule.isPublic,
      hiddenMark: rule.hiddenMark,
      canSee,
      canSeeProfile: (slug) =>
        canSee({ owner: slug, visibility: 'public', hidden: false }),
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
