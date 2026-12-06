// Alvos (#601, map #459): a social item named by `<kind>:<id>`, as the
// Curtidas, the Comentários públicos and the Moderação (#603) name what
// they are about. `diary:2026-11-20-1` is an entry of the Diário,
// `list:0123456789` a Lista, `comment:2026-11-20-1` a Comentário público.
// Each kind finds its item in the `DataStore`, with the target in it, so the
// Oculto keyed by target (#603) reaches it through `visibilityFor`.

import { Effect } from 'effect'
import type { DataStore } from '../data/DataStore.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { findDiaryEntry } from './diary-file.ts'
import { readFilmList } from './FilmList.ts'
import { findPublicComment } from './comment-file.ts'
import type { SocialItem, Visibility } from './visibility.ts'

/** The kinds a Curtida or a Comentário público is about. */
const REACTABLE_KINDS = ['diary', 'list'] as const

/** A target's kind and id. */
interface TargetName {
  readonly kind: string
  readonly id: string
}

const NAME = /^([a-z]+):([0-9a-z-]+)$/

/** `<kind>:<id>` apart, or `null` when it is not one. */
const parseTarget = (target: string): TargetName | null => {
  const match = NAME.exec(target)
  return match === null ? null : { kind: match[1] ?? '', id: match[2] ?? '' }
}

const finders: Readonly<
  Record<
    string,
    (id: string) => Effect.Effect<SocialItem | null, EngineError, DataStore>
  >
> = {
  diary: (id) =>
    Effect.map(findDiaryEntry(id), (entry) =>
      entry === null
        ? null
        : { owner: entry.author, visibility: entry.visibility, hidden: false },
    ),
  list: (id) =>
    Effect.map(readFilmList(id), (list) =>
      list === null
        ? null
        : { owner: list.owner, visibility: list.visibility, hidden: false },
    ),
  comment: (id) =>
    Effect.map(findPublicComment(id), (said) =>
      said === null
        ? null
        : { owner: said.author, visibility: 'public', hidden: false },
    ),
}

/** The item at `target`, with the target in it; `null` for none there or a
 * kind none of these is (a Perfil is the Moderação's own). */
export const socialTarget = (
  target: string,
): Effect.Effect<SocialItem | null, EngineError, DataStore> => {
  const name = parseTarget(target)
  const find = name === null ? undefined : finders[name.kind]
  if (name === null || find === undefined) return Effect.succeed(null)
  return Effect.map(find(name.id), (item) =>
    item === null ? null : { ...item, target },
  )
}

const notFound = (target: string) =>
  engineError('not_found', `nada encontrado em '${target}'`)

/** The target, when the rule's viewer sees it (her own private item too):
 * what the reads ask. A kind no Curtida or Comentário público is about is
 * `invalid_target`; none there, or unseen, `not_found`. */
export const visibleTarget = (
  rule: Visibility,
  target: string,
): Effect.Effect<SocialItem, EngineError, DataStore> =>
  Effect.gen(function* () {
    const name = parseTarget(target)
    if (name === null || !REACTABLE_KINDS.some((kind) => kind === name.kind))
      return yield* engineError(
        'invalid_usage',
        `alvo inválido: '${target}' (diary:<id> ou list:<id>)`,
        'invalid_target',
      )
    const item = yield* socialTarget(target)
    if (item === null || !rule.canSee(item)) return yield* notFound(target)
    return item
  })

/** A public target the rule's viewer sees: what a Curtida or a Comentário
 * público may be about. Her own private item is `not_found` too. */
export const reactableTarget = (
  rule: Visibility,
  target: string,
): Effect.Effect<SocialItem, EngineError, DataStore> =>
  Effect.filterOrFail(
    visibleTarget(rule, target),
    (item) => item.visibility === 'public',
    () => notFound(target),
  )
