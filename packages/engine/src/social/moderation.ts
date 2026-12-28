import { Effect } from 'effect'
import { DataStore, ENGINE_AUTHOR } from '../data/DataStore.ts'
import type { PersonWriteError, WrittenBy } from '../people/actions.ts'
import { readPeople, readPersonBySlug } from '../people/people.ts'
import {
  accountBehind,
  ownSignIn,
  type ResultCache,
  Run,
} from '../runtime/Run.ts'
import {
  type Environment,
  engineError,
  type EngineError,
} from '../runtime/EngineError.ts'
import {
  otherReleases,
  type Sqlite,
  type SqliteError,
  type Connection,
} from '../sqlite/Sqlite.ts'
import { shownTarget } from '../catalog/shown-target.ts'
import { dropFollow } from './profile.ts'
import { forgetAccepted } from './friend-invite.ts'
import {
  socialTarget,
  commentPath,
  readPublicComments,
  removePublicComment,
  type PublicComment,
  forgetHearts,
} from './comments.ts'
import {
  FLAG_REASONS,
  flagFile,
  readBlocks,
  readFlags,
  readHidden,
  writeBlocks,
  writeFlag,
  writeHidden,
  type Flag,
  type FlagReason,
  type FlagStatus,
  profileTarget,
  visibilityFor,
  type SocialItem,
  type Visibility,
} from './visibility.ts'
import { DELETED_SLUG } from '../sessions/history.ts'
import {
  closeHousehold,
  membership,
  newcomersOf,
  withNewcomers,
  householdsAround,
  tvGrants,
  withTvGrants,
  type Household,
  removeHousehold,
  writeHousehold,
} from '../households/Household.ts'
import { historyTargetOwner } from './target-names.ts'

// Moderação (#603, map #459, ADR 0012): Bloqueio, Denúncia and Oculto.
//
// - A Bloqueio is hers alone and works both ways: neither Pessoa sees the
//   other's Perfil or items, nor follows her (the rule in `visibility.ts`),
//   and blocking drops the follows between the two.
// - A Denúncia goes to the admins, about a target she sees; a reason from
//   `FLAG_REASONS`, and a text (required with `other`).
// - An admin hides a target (Oculto) or dismisses the Denúncia. Hiding
//   resolves the open Denúncias on it. The Oculto stays visible to its
//   author, with the notice, and to the admins.
//
// Only a Conta whose Pessoa has `admin: true` lists, decides and hides.

/** The longest text of a Denúncia. */
export const FLAG_TEXT_MAX = 1000

type Services = DataStore | Environment | Sqlite | ResultCache | Run

const notFound = (what: string) =>
  engineError('not_found', `nada encontrado em '${what}'`)

/** Her own Pessoa: only a Conta blocks, reports or moderates. */
const self = Effect.gen(function* () {
  const access = yield* accountBehind
  if (access === null)
    return yield* engineError(
      'invalid_usage',
      'só quem entrou com a própria Conta faz isso',
      'no_account',
    )
  return access.self
})

/** Her own Pessoa, an admin. */
const admin = Effect.gen(function* () {
  yield* ownSignIn
  const slug = yield* self
  const person = yield* readPersonBySlug(slug)
  if (!person.admin)
    return yield* engineError(
      'invalid_usage',
      'só um admin modera',
      'not_admin',
    )
  return slug
})

// --- targets -----------------------------------------------------------------

/** The kinds of item a Denúncia or an Oculto may name. */
const TARGET_KINDS: readonly string[] = [
  'profile',
  'diary',
  'list',
  'comment',
  'seen',
  'imports',
  'watches',
]

/** The item at `target`: a Perfil, found by the rule, or a Diário entry, a Lista, a Comentário público, a watched mark, an
 * import day or a Feed block (`socialTarget`). `invalid_target` for a target of no known kind, `not_found` for none there. */
const findTarget = (
  rule: Visibility,
  target: string,
): Effect.Effect<SocialItem, EngineError | SqliteError, Services> =>
  Effect.gen(function* () {
    const match = /^([a-z]+):(.+)$/.exec(target)
    const kind = match?.[1] ?? ''
    if (match === null || !TARGET_KINDS.includes(kind))
      return yield* engineError(
        'invalid_usage',
        `alvo inválido: '${target}'`,
        'invalid_target',
      )
    const slug = match[2] ?? ''
    const item =
      kind === 'profile'
        ? rule.isPublic(slug)
          ? ({ owner: slug, visibility: 'public', hidden: false } as const)
          : null
        : yield* socialTarget(target)
    return item ?? (yield* notFound(target))
  })

const write = <A, R>(
  input: WrittenBy,
  message: string,
  use: Effect.Effect<A, PersonWriteError, R>,
) =>
  Effect.flatMap(DataStore, (store) =>
    store.transactionFiles(
      { author: input.author ?? ENGINE_AUTHOR, message },
      () => use,
    ),
  )

// --- block -------------------------------------------------------------------

export interface BlockInput extends WrittenBy {
  /** The slug of the Perfil. */
  readonly handle: string
}

export interface BlockResult {
  readonly handle: string
  /** Whether she blocks the Perfil now. */
  readonly blocked: boolean
  /** Her document changed. */
  readonly new: boolean
}

/** She blocks the Perfil at `handle`, from today, and the follows between
 * the two go. Only a Perfil she sees; anything else is `not_found`. */
export const block = (
  input: BlockInput,
): Effect.Effect<BlockResult, PersonWriteError, Services> =>
  Effect.gen(function* () {
    const me = yield* self
    if (input.handle === me)
      return yield* engineError(
        'invalid_usage',
        'ninguém bloqueia o próprio Perfil',
        'self_block',
      )
    const blocks = yield* readBlocks(me)
    const result = { handle: input.handle, blocked: true }
    if (blocks.some((b) => b.person === input.handle))
      return { ...result, new: false }
    const rule = yield* visibilityFor(me)
    if (!rule.canSeeProfile(input.handle))
      return yield* engineError(
        'not_found',
        `nenhum Perfil se chama '${input.handle}'`,
      )
    const since = (yield* Run).today
    yield* Effect.flatMap(DataStore, (store) =>
      store.transactionFiles(
        {
          author: input.author ?? ENGINE_AUTHOR,
          message: `bloquear ${input.handle}`,
        },
        (db) =>
          Effect.gen(function* () {
            yield* writeBlocks(me, [
              ...(yield* readBlocks(me)),
              { person: input.handle, since },
            ])
            yield* dropFollow(db, me, input.handle)
            yield* dropFollow(db, input.handle, me)
          }),
      ),
    )
    return { ...result, new: true }
  })

/** She stops blocking `handle`; the follows do not come back. One she did
 * not block is no change. */
export const unblock = (
  input: BlockInput,
): Effect.Effect<BlockResult, PersonWriteError, Services> =>
  Effect.gen(function* () {
    const me = yield* self
    const blocks = yield* readBlocks(me)
    const result = { handle: input.handle, blocked: false }
    if (!blocks.some((b) => b.person === input.handle))
      return { ...result, new: false }
    yield* write(
      input,
      `desbloquear ${input.handle}`,
      writeBlocks(
        me,
        blocks.filter((b) => b.person !== input.handle),
      ),
    )
    return { ...result, new: true }
  })

// --- flag --------------------------------------------------------------------

export interface FlagInput extends WrittenBy {
  /** `<kind>:<id>`, as `profile:beto`. */
  readonly target: string
  readonly reason: FlagReason
  readonly text?: string
}

export interface FlagResult {
  readonly id: string
  /** A new Denúncia; `false` when hers on the target is still open. */
  readonly new: boolean
}

const checkFlagText = (input: FlagInput) => {
  const text = (input.text ?? '').trim()
  if (!FLAG_REASONS.includes(input.reason))
    return Effect.fail(
      engineError(
        'invalid_usage',
        `motivo inválido: '${String(input.reason)}'`,
        'invalid_reason',
      ),
    )
  if (input.reason === 'other' && text === '')
    return Effect.fail(
      engineError(
        'invalid_usage',
        'o motivo "outro" pede um texto',
        'text_required',
      ),
    )
  if (text.length > FLAG_TEXT_MAX)
    return Effect.fail(
      engineError(
        'invalid_usage',
        `o texto passa de ${FLAG_TEXT_MAX} letras`,
        'text_too_long',
      ),
    )
  return Effect.succeed(text)
}

/** Whether a stored target is the one asked about: a watched mark is one under either id of its work (#3377). */
const sameTarget = (asked: string) =>
  Effect.map(
    otherReleases,
    (releases) => (stored: string) =>
      shownTarget(releases, stored) === shownTarget(releases, asked),
  )

/** She reports a target she sees, not her own, to the admins. */
export const flag = (
  input: FlagInput,
): Effect.Effect<FlagResult, PersonWriteError, Services> =>
  Effect.gen(function* () {
    const me = yield* self
    const text = yield* checkFlagText(input)
    const isTarget = yield* sameTarget(input.target)
    const rule = yield* visibilityFor(me)
    const item = yield* findTarget(rule, input.target)
    if (!rule.canSee(item)) return yield* notFound(input.target)
    if (item.owner === me)
      return yield* engineError(
        'invalid_usage',
        'ninguém denuncia o que é dela',
        'self_flag',
      )
    const on = (yield* Run).today
    return yield* write(
      input,
      `denunciar ${input.target}`,
      Effect.gen(function* () {
        const all = yield* readFlags
        const open = all.find(
          (f) => f.status === 'open' && f.reporter === me && isTarget(f.target),
        )
        if (open !== undefined) return { id: open.id, new: false }
        const last = all.reduce((n, f) => Math.max(n, Number(f.id) || 0), 0)
        const id = String(last + 1).padStart(6, '0')
        yield* writeFlag({
          id,
          reporter: me,
          target: input.target,
          owner: item.owner,
          reason: input.reason,
          text,
          on,
          status: 'open',
        })
        return { id, new: true }
      }),
    )
  })

export interface FlagsInput {
  /** `open` when left out. */
  readonly status?: FlagStatus
}

/** The Denúncias with that status, oldest first; admins only. */
export const flags = (
  input: FlagsInput,
): Effect.Effect<readonly Flag[], EngineError, DataStore | Environment> =>
  Effect.gen(function* () {
    yield* admin
    const status = input.status ?? 'open'
    return (yield* readFlags).filter((f) => f.status === status)
  })

export interface DismissFlagInput extends WrittenBy {
  readonly id: string
}

export interface DismissFlagResult {
  readonly id: string
  readonly status: FlagStatus
  /** The Denúncia changed: it was open. */
  readonly new: boolean
}

/** An admin closes an open Denúncia without hiding anything. */
export const dismissFlag = (
  input: DismissFlagInput,
): Effect.Effect<DismissFlagResult, PersonWriteError, Services> =>
  Effect.gen(function* () {
    const me = yield* admin
    const found = (yield* readFlags).find((f) => f.id === input.id)
    if (found === undefined) return yield* notFound(flagFile(input.id))
    if (found.status !== 'open')
      return { id: found.id, status: found.status, new: false }
    const on = (yield* Run).today
    yield* write(
      input,
      `dispensar denúncia ${found.id}`,
      writeFlag({
        ...found,
        status: 'dismissed',
        resolvedBy: me,
        resolvedOn: on,
      }),
    )
    return { id: found.id, status: 'dismissed' as const, new: true }
  })

// --- hide --------------------------------------------------------------------

export interface HideInput extends WrittenBy {
  /** `<kind>:<id>`, as `profile:beto`. */
  readonly target: string
  /** Why, which her notice shows. */
  readonly reason: string
}

export interface HideResult {
  readonly target: string
  readonly hidden: boolean
  /** `moderation/hidden.md` changed. */
  readonly new: boolean
}

/** An admin hides the target, and the open Denúncias on it are resolved. */
export const hide = (
  input: HideInput,
): Effect.Effect<HideResult, PersonWriteError, Services> =>
  Effect.gen(function* () {
    const me = yield* admin
    const rule = yield* visibilityFor(me)
    yield* findTarget(rule, input.target)
    const isTarget = yield* sameTarget(input.target)
    const on = (yield* Run).today
    const result = { target: input.target, hidden: true }
    const changed = yield* write(
      input,
      `ocultar ${input.target}`,
      Effect.gen(function* () {
        const marks = new Map(yield* readHidden)
        if ([...marks.keys()].some(isTarget)) return false
        marks.set(input.target, {
          target: input.target,
          by: me,
          on,
          reason: input.reason.trim(),
        })
        yield* writeHidden(marks.values())
        for (const f of yield* readFlags)
          if (f.status === 'open' && isTarget(f.target))
            yield* writeFlag({
              ...f,
              status: 'resolved',
              resolvedBy: me,
              resolvedOn: on,
            })
        return true
      }),
    )
    return { ...result, new: changed }
  })

export interface UnhideInput extends WrittenBy {
  readonly target: string
}

/** An admin shows the target again. */
export const unhide = (
  input: UnhideInput,
): Effect.Effect<HideResult, PersonWriteError, Services> =>
  Effect.gen(function* () {
    yield* admin
    const result = { target: input.target, hidden: false }
    const marks = new Map(yield* readHidden)
    const hidden = [...marks.keys()].filter(yield* sameTarget(input.target))
    if (hidden.length === 0) return { ...result, new: false }
    for (const target of hidden) marks.delete(target)
    yield* write(input, `mostrar ${input.target}`, writeHidden(marks.values()))
    return { ...result, new: true }
  })

export interface ProfileHideInput extends WrittenBy {
  /** The slug of the Perfil. */
  readonly handle: string
  readonly reason: string
}

/** An admin hides the whole Perfil, and with it every item of hers. */
export const profileHide = (
  input: ProfileHideInput,
): Effect.Effect<HideResult, PersonWriteError, Services> =>
  hide({ ...input, target: profileTarget(input.handle) })

// The social data of map #459 that names a Pessoa whose Conta is deleted (#606), in documents that are not hers.
// Her own documents (`diary/<slug>/`, `lists/<slug>/`, `follows/<slug>.md`, `blocks/<slug>.md`) go with every other
// document under her slug (`people/delete-account.ts`); this takes her out of everyone else's:
//
//   hearts/<other>.md         the Curtidas of others on her Diário entries,
//                             Listas and watched marks go (hers,
//                             `hearts/<slug>.md`, go with her documents)
//   comments/<kind>/<id>/     her Comentários públicos go, and so do those
//                             of others on her entries, Listas and watched
//                             marks and import days (`seen:`, `imports:`)
//   follows/<other>.md        the Seguir of others to her go
//   blocks/<other>.md         the Bloqueios of others on her go
//   moderation/flags/<id>.md  a Denúncia she made, or about something of
//                             hers or a comment that went, goes; one she resolved as admin keeps
//                             the resolution, with `pessoa-excluida` as who
//   moderation/hidden.md      the Oculto on her Perfil, an item of hers or
//                             a comment that went goes; one she hid as admin
//                             stays, by `pessoa-excluida`
//
// A copy of one of her Listas keeps its `cloned_from`: the id names no one, as when she deletes the Lista herself.

const FOLLOWS_FOLDER = 'follows'
const BLOCKS_FOLDER = 'blocks'

/** The slug of `<folder>/<slug>.md`. */
const fileSlug = (folder: string, path: string) =>
  path.slice(folder.length + 1, -'.md'.length)

/** The target of a Lista, or of a Diário entry not yet moved into her Histórico (#1744), among her removed documents
 * (`lists/<slug>/<id>.md`, `diary/<slug>/<id>.md`). */
const ITEM_PATH = /^(diary|lists)\/[^/]+\/([^/]+)\.md$/u

const itemTarget = (path: string): string[] => {
  const match = ITEM_PATH.exec(path)
  if (match === null) return []
  return [`${match[1] === 'lists' ? 'list' : 'diary'}:${match[2]}`]
}

/** Whether the target goes: one of `items`, or a watched mark of hers. */
const goneTarget = (
  target: string,
  slugs: ReadonlySet<string>,
  items: ReadonlySet<string>,
) => items.has(target) || slugs.has(historyTargetOwner(target) ?? '')

/** Her Comentários públicos, and the others' on her items. */
const goneComment = (
  said: PublicComment,
  slugs: ReadonlySet<string>,
  items: ReadonlySet<string>,
) => slugs.has(said.author) || goneTarget(said.target, slugs, items)

const anonymous = (slug: string, slugs: ReadonlySet<string>) =>
  slugs.has(slug) ? DELETED_SLUG : slug

/** Whether a Casa has a Dono in it, other than the Pessoas in `leaving`. */
const ownedHousehold = (leaving: ReadonlySet<string>) =>
  Effect.map(readPeople, (people) => {
    const owners = new Set(
      people.flatMap((p) => (p.owner && !leaving.has(p.slug) ? [p.slug] : [])),
    )
    return (casa: Household) => casa.members.some((slug) => owners.has(slug))
  })

/** Closes the Casas of a Pessoa who stays in them but is no longer Dono,
 * where no one else is. `named` is for a Casa that cannot be read and names
 * her, as in `householdsAround`. Inside a transaction. */
export const closeUnownedHouseholds = (slug: string, named?: 'fail' | 'skip') =>
  Effect.gen(function* () {
    const her = new Set([slug])
    const owned = yield* ownedHousehold(her)
    for (const casa of yield* householdsAround(her, named))
      if (casa.members.includes(slug) && !owned(casa))
        yield* closeHousehold(casa)
  })

/** Every slug a Casa's document has. */
const namesIn = (casa: Household) => [
  ...casa.members,
  casa.createdBy,
  ...casa.list.map((entry) => entry.addedBy),
  ...casa.episodes.map((episode) => episode.by ?? ''),
  ...[...newcomersOf(casa)].flat(),
  ...[...tvGrants(casa).values()].flatMap((grant) =>
    [...grant.remotes.values()].map((remote) => remote.person),
  ),
]

/** Takes the Pessoas out of every Casa. One left with nobody goes: the paths
 * it removed. One left with no Dono stays, with every way in and every key
 * ended: nobody could change them any more. */
const leaveHouseholds = (slugs: ReadonlySet<string>) =>
  Effect.gen(function* () {
    const removed: string[] = []
    const owned = yield* ownedHousehold(slugs)
    for (const casa of yield* householdsAround(slugs)) {
      if (!namesIn(casa).some((name) => slugs.has(name))) continue
      const members = casa.members.filter((member) => !slugs.has(member))
      if (members.length === 0) {
        removed.push(...(yield* removeHousehold(casa.slug)))
        continue
      }
      const rest = new Map(casa.rest)
      for (const slug of slugs) rest.delete(membership(slug))
      const seated = {
        ...casa,
        members,
        rest,
        createdBy: anonymous(casa.createdBy, slugs),
        list: casa.list.map((entry) => ({
          ...entry,
          addedBy: anonymous(entry.addedBy, slugs),
        })),
        episodes: casa.episodes.map((episode) => ({
          ...episode,
          by: episode.by && anonymous(episode.by, slugs),
        })),
      }
      // The remotes a TV remembers go with who brought them.
      const left = withNewcomers(
        withTvGrants(seated, tvGrants(seated)),
        new Map(
          [...newcomersOf(seated)].flatMap(([slug, by]) =>
            slugs.has(slug) ? [] : [[slug, anonymous(by, slugs)]],
          ),
        ),
      )
      yield* owned(left) ? writeHousehold(left) : closeHousehold(left)
    }
    return removed
  })

/** Whether a Denúncia about her is open, or an Oculto of hers stands. */
export const underModeration = (slug: string) =>
  Effect.gen(function* () {
    if (
      (yield* readFlags).some(
        (flag) => flag.status === 'open' && flag.owner === slug,
      )
    )
      return true
    return goneMarks(yield* readHidden, slug)
  })

/** Whether one of the Ocultos is her Perfil or a watched mark of hers. Her
 * entries, Listas and comentários are documents she made. */
const goneMarks = (hidden: ReadonlyMap<string, unknown>, slug: string) =>
  [...hidden.keys()].some((target) =>
    goneTarget(target, new Set([slug]), new Set([`profile:${slug}`])),
  )

/** Takes the Pessoas, and the targets that go with them, out of the
 * Denúncias and the Ocultos. Returns the paths it removed. */
const forgetFlagged = (slugs: ReadonlySet<string>, gone: ReadonlySet<string>) =>
  Effect.gen(function* () {
    const store = yield* DataStore
    const removed: string[] = []
    for (const flag of yield* readFlags) {
      if (
        slugs.has(flag.reporter) ||
        slugs.has(flag.owner) ||
        goneTarget(flag.target, slugs, gone)
      ) {
        yield* store.remove(flagFile(flag.id))
        removed.push(flagFile(flag.id))
      } else if (flag.resolvedBy !== undefined && slugs.has(flag.resolvedBy))
        yield* writeFlag({ ...flag, resolvedBy: DELETED_SLUG })
    }
    const hidden = [...(yield* readHidden).values()]
    const marks = hidden
      .filter((m) => !goneTarget(m.target, slugs, gone))
      .map((m) => ({ ...m, by: anonymous(m.by, slugs) }))
    if (
      marks.length !== hidden.length ||
      marks.some((m, n) => m.by !== hidden[n]?.by)
    )
      yield* writeHidden(marks)
    return removed
  })

/** Takes the Pessoas out of the social documents of everyone else; inside
 * the deletion's transaction. Returns the paths it removed. */
export const forgetSocial = (
  db: Connection | null,
  slugs: ReadonlySet<string>,
  removedPaths: readonly string[],
): Effect.Effect<
  string[],
  EngineError | SqliteError,
  DataStore | Environment
> =>
  Effect.gen(function* () {
    const store = yield* DataStore
    const removed: string[] = []
    // Every target that goes: her Perfil, her entries and Listas, then the
    // comments on them and hers.
    const formerEntries =
      db === null
        ? []
        : yield* db.all(
            `SELECT 'diary:' || entry AS target FROM watch_notes
        WHERE entry IS NOT NULL AND person IN (SELECT value FROM json_each(?))`,
            JSON.stringify([...slugs]),
          )
    const gone = new Set([
      ...[...slugs].map((slug) => `profile:${slug}`),
      ...removedPaths.flatMap(itemTarget),
      // Her watches that were Diário entries keep the entry's target.
      ...formerEntries.map((row) => String(row['target'])),
    ])
    for (const said of yield* readPublicComments) {
      if (!goneComment(said, slugs, gone)) continue
      yield* removePublicComment(said)
      if (db !== null)
        yield* db.run('DELETE FROM public_comments WHERE id = ?', said.id)
      removed.push(commentPath(said.target, said.id))
      gone.add(`comment:${said.id}`)
    }
    yield* forgetHearts(db, (t) => goneTarget(t, slugs, gone), slugs)
    for (const path of yield* store.list(FOLLOWS_FOLDER)) {
      const follower = fileSlug(FOLLOWS_FOLDER, path)
      if (slugs.has(follower)) continue
      for (const slug of slugs) yield* dropFollow(db, follower, slug)
    }
    yield* forgetAccepted(slugs)
    removed.push(...(yield* leaveHouseholds(slugs)))
    for (const path of yield* store.list(BLOCKS_FOLDER)) {
      const blocker = fileSlug(BLOCKS_FOLDER, path)
      if (slugs.has(blocker)) continue
      const blocks = yield* readBlocks(blocker)
      const kept = blocks.filter((b) => !slugs.has(b.person))
      if (kept.length !== blocks.length) yield* writeBlocks(blocker, kept)
    }
    removed.push(...(yield* forgetFlagged(slugs, gone)))
    return removed
  })

// What the Moderação screens read (#604, map #459), beside the writes of `moderation.ts`: her Bloqueios with each
// Pessoa's name (Meu gosto), and the Denúncias with the names of who reported and whose the target is (the admins'
// queue in Operações).

/** A Pessoa she blocks, as Meu gosto lists her. */
export interface BlockedPerson {
  readonly handle: string
  readonly name: string
  readonly since: string
}

/** A Denúncia as the admins' queue shows it. */
export interface FlagView extends Flag {
  readonly reporterName: string
  readonly ownerName: string
}

/** Her name, or the slug when her file is gone. */
const nameOf = (slug: string) =>
  readPersonBySlug(slug).pipe(
    Effect.map((person) => person.name),
    Effect.orElseSucceed(() => slug),
  )

/** The Pessoas she blocks, by name; only her own Conta asks. */
export const blocking: Effect.Effect<
  readonly BlockedPerson[],
  EngineError,
  DataStore
> = Effect.gen(function* () {
  const access = yield* accountBehind
  if (access === null)
    return yield* engineError(
      'invalid_usage',
      'só quem entrou com a própria Conta faz isso',
      'no_account',
    )
  const blocks = yield* readBlocks(access.self)
  const people = yield* Effect.forEach(blocks, (b) =>
    Effect.map(nameOf(b.person), (name) => ({
      handle: b.person,
      name,
      since: b.since,
    })),
  )
  return people.toSorted((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
})

/** `flags`, with the names; admins only. */
export const flagQueue = (
  input: FlagsInput,
): Effect.Effect<readonly FlagView[], EngineError, DataStore | Environment> =>
  Effect.gen(function* () {
    const found = yield* flags(input)
    return yield* Effect.forEach(found, (f) =>
      Effect.gen(function* () {
        return {
          ...f,
          reporterName: yield* nameOf(f.reporter),
          ownerName: yield* nameOf(f.owner),
        }
      }),
    )
  })
