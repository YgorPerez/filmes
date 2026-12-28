import { Effect } from 'effect'
import { isIsoDate } from '../compat/text.ts'
import { existingUsers, DataStore, readAccounts } from '../data/DataStore.ts'
import {
  formatMarkdown,
  parseMarkdown,
  isMapping,
  isSequence,
  pyStrValue,
  type YamlMapping,
  type YamlValue,
} from '../data/yaml.ts'
import {
  engineError,
  type EngineError,
  type Environment,
} from '../runtime/EngineError.ts'
import {
  otherReleases,
  type Sqlite,
  type SqliteError,
} from '../sqlite/Sqlite.ts'
import { shownTarget } from '../catalog/shown-target.ts'
import { readPersonBySlug } from '../people/people.ts'
import { AccountAccess } from '../runtime/Run.ts'
import type { Person } from '../people/Person.ts'

// The documents of Moderação (#603, map #459), which the visibility rule reads and `moderation.ts` writes:
//
//   blocks/<slug>.md          whom she blocks: `blocking: [{person, since}]`
//   moderation/hidden.md      what the admins hid: `hidden: [{target, by,
//                             on, reason}]`
//   moderation/flags/<id>.md  one Denúncia: reporter, target, owner,
//                             reason, on,
//                             status (and resolved_by, resolved_on); the
//                             text is the body
//
// A target is `<kind>:<id>` (`profile:beto`). The Oculto mark lives here, keyed by the target, not in the item's
// own document: the Diário (#592), the Listas (#595) and the Comentários públicos (#601) need no field for it, only
// their kind in `TARGET_KINDS` of `moderation.ts`, found by `socialTarget` (`targets.ts`).

const BLOCKS_FOLDER = 'blocks'
const FLAGS_FOLDER = 'moderation/flags'
const HIDDEN_FILE = 'moderation/hidden.md'

const blocksFile = (slug: string) => `${BLOCKS_FOLDER}/${slug}.md`
export const flagFile = (id: string) => `${FLAGS_FOLDER}/${id}.md`

/** One Pessoa she blocks, since the day she did. */
interface Block {
  readonly person: string
  readonly since: string
}

/** Oculto [hidden]: who hid the target, when and why. */
interface HiddenMark {
  readonly target: string
  readonly by: string
  readonly on: string
  readonly reason: string
}

export const FLAG_REASONS = [
  'spam',
  'harassment',
  'hate',
  'sexual',
  'spoiler',
  'copyright',
  'other',
] as const
export type FlagReason = (typeof FLAG_REASONS)[number]

export const FLAG_STATUSES = ['open', 'resolved', 'dismissed'] as const
export type FlagStatus = (typeof FLAG_STATUSES)[number]

/** Denúncia [flag], as its document keeps it. */
export interface Flag {
  readonly id: string
  readonly reporter: string
  readonly target: string
  /** Whose the target is. */
  readonly owner: string
  readonly reason: FlagReason
  readonly text: string
  readonly on: string
  readonly status: FlagStatus
  readonly resolvedBy?: string
  readonly resolvedOn?: string
}

const invalid = (file: string, what: string) =>
  engineError('invalid_data', `${file}: ${what}`)

const text = (fields: YamlMapping, key: string) => {
  const value = fields.get(key)
  return value === undefined || value === null ? null : pyStrValue(value)
}

const date = (fields: YamlMapping, key: string) => {
  const value = text(fields, key)
  return value !== null && isIsoDate(value) ? value : null
}

/** The frontmatter's list under `key`, each item a mapping. */
const readList = (
  path: string,
  key: string,
): Effect.Effect<readonly YamlMapping[], EngineError, DataStore> =>
  Effect.gen(function* () {
    const store = yield* DataStore
    const content = yield* store.read(path)
    if (content === null) return []
    const file = yield* store.locate(path)
    const { frontmatter } = yield* parseMarkdown(file, content)
    const list = isMapping(frontmatter) ? (frontmatter.get(key) ?? []) : null
    if (!isSequence(list) || !list.every(isMapping))
      return yield* invalid(file, `'${key}' não é uma lista`)
    return list
  })

const writeList = (
  path: string,
  key: string,
  items: readonly YamlMapping[],
): Effect.Effect<void, EngineError, DataStore> =>
  Effect.flatMap(DataStore, (store) =>
    store.write(path, formatMarkdown(new Map([[key, items]]))),
  )

// --- blocks ------------------------------------------------------------------

/** Whom the Pessoa blocks; none without her document. */
export const readBlocks = (
  slug: string,
): Effect.Effect<readonly Block[], EngineError, DataStore> =>
  Effect.gen(function* () {
    const path = blocksFile(slug)
    const items = yield* readList(path, 'blocking')
    return yield* Effect.forEach(items, (fields) => {
      const person = text(fields, 'person')
      const since = date(fields, 'since')
      return person === null || since === null
        ? Effect.fail(invalid(path, 'Bloqueio inválido'))
        : Effect.succeed({ person, since })
    })
  })

export const writeBlocks = (slug: string, blocks: readonly Block[]) =>
  writeList(
    blocksFile(slug),
    'blocking',
    blocks.map(
      (b) =>
        new Map([
          ['person', b.person],
          ['since', b.since],
        ]),
    ),
  )

/** Every pair blocked, either way, as `a\nb` both orders. */
export const blockedPairs: Effect.Effect<
  ReadonlySet<string>,
  EngineError,
  DataStore
> = Effect.gen(function* () {
  const store = yield* DataStore
  const pairs = new Set<string>()
  for (const path of yield* store.list(BLOCKS_FOLDER)) {
    const slug = path.slice(BLOCKS_FOLDER.length + 1, -'.md'.length)
    for (const b of yield* readBlocks(slug)) {
      pairs.add(`${slug}\n${b.person}`)
      pairs.add(`${b.person}\n${slug}`)
    }
  }
  return pairs
})

// --- hidden ------------------------------------------------------------------

/** What the admins hid, by target. */
export const readHidden: Effect.Effect<
  ReadonlyMap<string, HiddenMark>,
  EngineError,
  DataStore
> = Effect.gen(function* () {
  const items = yield* readList(HIDDEN_FILE, 'hidden')
  const marks = new Map<string, HiddenMark>()
  for (const fields of items) {
    const target = text(fields, 'target')
    const by = text(fields, 'by')
    const on = date(fields, 'on')
    if (target === null || by === null || on === null)
      return yield* invalid(HIDDEN_FILE, 'Oculto inválido')
    marks.set(target, { target, by, on, reason: text(fields, 'reason') ?? '' })
  }
  return marks
})

export const writeHidden = (marks: Iterable<HiddenMark>) =>
  writeList(
    HIDDEN_FILE,
    'hidden',
    [...marks].map(
      (m) =>
        new Map([
          ['target', m.target],
          ['by', m.by],
          ['on', m.on],
          ['reason', m.reason],
        ]),
    ),
  )

// --- flags -------------------------------------------------------------------

const isOneOf = <T extends string>(
  list: readonly T[],
  value: string | null,
): value is T => list.includes(value as T)

const decodeFlag = (
  id: string,
  path: string,
  fields: YamlValue,
  body: string,
): Effect.Effect<Flag, EngineError> => {
  const map = isMapping(fields) ? fields : new Map<string, YamlValue>()
  const reporter = text(map, 'reporter')
  const target = text(map, 'target')
  const owner = text(map, 'owner')
  const reason = text(map, 'reason')
  const on = date(map, 'on')
  const status = text(map, 'status')
  if (
    reporter === null ||
    target === null ||
    owner === null ||
    on === null ||
    !isOneOf(FLAG_REASONS, reason) ||
    !isOneOf(FLAG_STATUSES, status)
  )
    return Effect.fail(invalid(path, 'Denúncia inválida'))
  const resolvedBy = text(map, 'resolved_by')
  const resolvedOn = date(map, 'resolved_on')
  return Effect.succeed({
    id,
    reporter,
    target,
    owner,
    reason,
    text: body.trim(),
    on,
    status,
    ...(resolvedBy !== null && { resolvedBy }),
    ...(resolvedOn !== null && { resolvedOn }),
  })
}

/** Every Denúncia, oldest first (the ids count up). */
export const readFlags: Effect.Effect<readonly Flag[], EngineError, DataStore> =
  Effect.gen(function* () {
    const store = yield* DataStore
    const flags: Flag[] = []
    for (const path of yield* store.list(FLAGS_FOLDER)) {
      const content = yield* store.read(path)
      if (content === null) continue
      const file = yield* store.locate(path)
      const { frontmatter, body } = yield* parseMarkdown(file, content)
      const id = path.slice(FLAGS_FOLDER.length + 1, -'.md'.length)
      flags.push(yield* decodeFlag(id, file, frontmatter, body))
    }
    return flags
  })

export const writeFlag = (flag: Flag) =>
  Effect.flatMap(DataStore, (store) => {
    const fields = new Map<string, YamlValue>([
      ['reporter', flag.reporter],
      ['target', flag.target],
      ['owner', flag.owner],
      ['reason', flag.reason],
      ['on', flag.on],
      ['status', flag.status],
    ])
    if (flag.resolvedBy !== undefined)
      fields.set('resolved_by', flag.resolvedBy)
    if (flag.resolvedOn !== undefined)
      fields.set('resolved_on', flag.resolvedOn)
    return store.write(
      flagFile(flag.id),
      formatMarkdown(fields, flag.text === '' ? '' : `${flag.text}\n`),
    )
  })

// Who sees what on the public side (#591, map #459, ADR 0012): the one rule every social read asks. A Pessoa is public when
// she has her own Conta (`self`) and has not turned her Perfil off; a guest, a kid and any Pessoa without a Conta never are,
// whatever a keeper does. A social item (a Diário entry, a Lista, a follow, a Comentário público) is seen by its author
// always, and by anyone else only when its author is public, the item is public and it is not Oculto. Each step is a barrier
// in `BARRIERS`. A Bloqueio (#603) keeps the two Pessoas from each other's items both ways; an admin passes the Oculto
// barrier (the item's own mark, the target's in `moderation/hidden.md`, or her whole Perfil hidden), never the others.

/** Quem olha [viewer]: her own Pessoa (`self`), or `null` for nobody logged in. */
export type Viewer = string | null

/** How the viewer looks (#1683, map #1676): as herself, or, on her own Perfil, as someone who follows her and is not her
 * ("Como os outros me veem"). A flag on the rule, never another Pessoa's identity: the author's own view and the admin's
 * pass over the Oculto are dropped, and a section that shows only to her followers shows. */
export type ViewAs = 'self' | 'follower'

/** Item social [social item]: what a social read may show. */
export interface SocialItem {
  /** The Pessoa who wrote it, the `self` of her Conta. */
  readonly owner: string
  readonly visibility: 'public' | 'private'
  /** Oculto by its own mark. */
  readonly hidden: boolean
  /** Its target, `<kind>:<id>` (`targets.ts`), when an admin may hide it (#603). */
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
  /** The Oculto mark on a target, for the notice its author and the admins see; `null` when it is not hidden. */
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

/** What the admins hid, by the target the items have now: a mark on a film's other release (#3377) hides the entry shown. */
const hiddenByShown = Effect.gen(function* () {
  const hidden = yield* readHidden
  if (![...hidden.keys()].some((target) => target.startsWith('seen:')))
    return hidden
  const releases = yield* otherReleases
  return new Map(
    [...hidden].map(([target, mark]) => [shownTarget(releases, target), mark]),
  )
})

/** The rule for `viewer`, over the Perfis public now, the Bloqueios and what the admins hid. `as: 'follower'` reads as one
 * of her followers (`ViewAs`): she is no author of anything and no admin. */
export const visibilityFor = (
  viewer: Viewer,
  as: ViewAs = 'self',
): Effect.Effect<
  Visibility,
  EngineError | SqliteError,
  DataStore | Environment | Sqlite
> =>
  Effect.gen(function* () {
    const open = yield* publicPeople
    const pairs = yield* blockedPairs
    const hidden = yield* hiddenByShown
    const asFollower = as === 'follower'
    const admin =
      !asFollower &&
      viewer !== null &&
      !(yield* AccountAccess)?.borrowed &&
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

/** Whether the Pessoa has a public Perfil: her own Conta, and not turned off. */
export const isPublic = (
  person: string,
): Effect.Effect<
  boolean,
  EngineError | SqliteError,
  DataStore | Environment | Sqlite
> => Effect.map(visibilityFor(null), (rule) => rule.isPublic(person))

/** Whether `viewer` may see `item`. A read of many items loads the rule once, with `visibilityFor`. */
export const canSee = (
  viewer: Viewer,
  item: SocialItem,
): Effect.Effect<
  boolean,
  EngineError | SqliteError,
  DataStore | Environment | Sqlite
> => Effect.map(visibilityFor(viewer), (rule) => rule.canSee(item))
