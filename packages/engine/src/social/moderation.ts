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

import { Effect } from 'effect'
import { DataStore, ENGINE_AUTHOR } from '../data/DataStore.ts'
import type { PersonWriteError, WrittenBy } from '../people/actions.ts'
import { readPersonBySlug } from '../people/people.ts'
import { AccountAccess } from '../runtime/AccountAccess.ts'
import type { Environment } from '../runtime/Environment.ts'
import type { ResultCache } from '../runtime/ResultCache.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import type { Sqlite, SqliteError } from '../sqlite/Sqlite.ts'
import { dropFollow } from './follows.ts'
import { socialTarget } from './targets.ts'
import {
  FLAG_REASONS,
  FLAG_STATUSES,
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
} from './moderation-data.ts'
import {
  profileTarget,
  visibilityFor,
  type SocialItem,
  type Visibility,
} from './visibility.ts'

export {
  FLAG_REASONS,
  FLAG_STATUSES,
  type Flag,
  type FlagReason,
  type FlagStatus,
}

/** The longest text of a Denúncia. */
export const FLAG_TEXT_MAX = 1000

type Services = DataStore | Environment | Sqlite | ResultCache | Run

const notFound = (what: string) =>
  engineError('not_found', `nada encontrado em '${what}'`)

/** Her own Pessoa: only a Conta blocks, reports or moderates. */
const self = Effect.gen(function* () {
  const access = yield* AccountAccess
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
]

/** The item at `target`: a Perfil, found by the rule, or a Diário entry,
 * a Lista, a Comentário público, a watched mark or an import day
 * (`socialTarget`). `invalid_target` for a
 * target of no known kind, `not_found` for none there. */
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

/** She reports a target she sees, not her own, to the admins. */
export const flag = (
  input: FlagInput,
): Effect.Effect<FlagResult, PersonWriteError, Services> =>
  Effect.gen(function* () {
    const me = yield* self
    const text = yield* checkFlagText(input)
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
          (f) =>
            f.status === 'open' &&
            f.reporter === me &&
            f.target === input.target,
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
    const on = (yield* Run).today
    const result = { target: input.target, hidden: true }
    const changed = yield* write(
      input,
      `ocultar ${input.target}`,
      Effect.gen(function* () {
        const marks = new Map(yield* readHidden)
        if (marks.has(input.target)) return false
        marks.set(input.target, {
          target: input.target,
          by: me,
          on,
          reason: input.reason.trim(),
        })
        yield* writeHidden(marks.values())
        for (const f of yield* readFlags)
          if (f.status === 'open' && f.target === input.target)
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
    if (!marks.delete(input.target)) return { ...result, new: false }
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
