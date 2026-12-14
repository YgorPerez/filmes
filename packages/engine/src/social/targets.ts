// Alvos (#601, map #459): a social item named by `<kind>:<id>`, as the
// Curtidas, the Comentários públicos and the Moderação (#603) name what
// they are about. `diary:2026-11-20-1` is a watch of the Histórico that was
// that entry of the Diário (#1744: it keeps the entry's target),
// `list:0123456789` a Lista, `comment:2026-11-20-1` a Comentário público.
// `seen:beto.tt0000001` is a watched mark (#1678, map #1676): Beto's film in
// his Perfil's "Já viu", one target per Pessoa and film whatever marks it
// (an import, a Nota, a Sessão), so a re-import or a new Nota keeps its
// Curtidas and comments. Each kind finds its item, with the target in it,
// so the Oculto keyed by target (#603) reaches it through `visibilityFor`.
// A watched mark is public while the film is in her "Já viu" (the switch
// on, a Já visto outside her public Diário); when it goes, the item turns
// private: its reactions stay stored, for her eyes only, and come back
// with the mark.

import { Effect } from 'effect'
import type { DataStore } from '../data/DataStore.ts'
import type { Environment } from '../runtime/Environment.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { Sqlite, type SqliteError } from '../sqlite/Sqlite.ts'
import { readPersonBySlug } from '../people/people.ts'
import { readFilmList } from './FilmList.ts'
import { findPublicComment } from './comment-file.ts'
import { watchedFilms } from './watched.ts'
import type { SocialItem, Visibility } from './visibility.ts'

/** The kinds a Curtida or a Comentário público is about. */
const REACTABLE_KINDS = ['diary', 'list', 'seen'] as const

/** A target's kind and id. */
interface TargetName {
  readonly kind: string
  readonly id: string
}

const NAME = /^([a-z]+):([0-9a-z.-]+)$/

/** `<kind>:<id>` apart, or `null` when it is not one. */
const parseTarget = (target: string): TargetName | null => {
  const match = NAME.exec(target)
  return match === null ? null : { kind: match[1] ?? '', id: match[2] ?? '' }
}

type Services = DataStore | Environment | Sqlite

type FindError = EngineError | SqliteError

/** The target of her watched mark of `film`. */
export const watchedTarget = (handle: string, film: string) =>
  `seen:${handle}.${film}`

const SEEN_ID = /^([0-9a-z-]+)\.([0-9a-z]+)$/

/** The Pessoa and the film of a watched mark's target, or `null`. */
export const watchedTargetParts = (
  target: string,
): { readonly handle: string; readonly film: string } | null => {
  const name = parseTarget(target)
  const match = name?.kind === 'seen' ? SEEN_ID.exec(name.id) : null
  return match === null
    ? null
    : { handle: match[1] ?? '', film: match[2] ?? '' }
}

const finders: Readonly<
  Record<
    string,
    (id: string) => Effect.Effect<SocialItem | null, FindError, Services>
  >
> = {
  diary: (id) =>
    Effect.gen(function* () {
      const row = yield* (yield* Sqlite).read((db) =>
        db.get(
          'SELECT person, visibility FROM watch_notes WHERE entry = ?',
          id,
        ),
      )
      if (row === undefined) return null
      const owner = String(row['person'])
      const shown = yield* readPersonBySlug(owner).pipe(
        Effect.map((person) => person.profile.showHistory),
        Effect.orElseSucceed(() => false),
      )
      return {
        owner,
        visibility:
          shown && row['visibility'] === 'public' ? 'public' : 'private',
        hidden: false,
      }
    }),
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

/** Finds the items at `targets` and the like: the watched marks among
 * them read her "Já viu" once per Pessoa, so a Feed's posters cost one
 * read each. */
export const targetFinder = (
  targets: readonly string[],
): Effect.Effect<
  (target: string) => Effect.Effect<SocialItem | null, FindError, Services>,
  FindError,
  Services
> =>
  Effect.gen(function* () {
    const marks = targets.flatMap((t) => watchedTargetParts(t) ?? [])
    const films = yield* watchedFilms(marks.map((mark) => mark.handle))
    const people = new Set(marks.map((mark) => mark.handle))
    const seen = (
      target: string,
    ): Effect.Effect<SocialItem | null, FindError, Services> => {
      const mark = watchedTargetParts(target)
      if (mark === null) return Effect.succeed(null)
      const known = people.has(mark.handle)
        ? Effect.succeed(films.get(mark.handle))
        : Effect.map(watchedFilms([mark.handle]), (all) => all.get(mark.handle))
      return Effect.flatMap(known, (shown) =>
        Effect.map(personExists(mark.handle), (exists) =>
          exists
            ? {
                owner: mark.handle,
                visibility:
                  shown?.has(mark.film) === true ? 'public' : 'private',
                hidden: false,
              }
            : null,
        ),
      )
    }
    return (target) => {
      const name = parseTarget(target)
      const find =
        name === null
          ? undefined
          : name.kind === 'seen'
            ? () => seen(target)
            : finders[name.kind]
      if (name === null || find === undefined) return Effect.succeed(null)
      return Effect.map(find(name.id), (item) =>
        item === null ? null : { ...item, target },
      )
    }
  })

/** Whether the Pessoa has a file. */
const personExists = (slug: string) =>
  Effect.map(
    readPersonBySlug(slug).pipe(Effect.orElseSucceed(() => null)),
    (person) => person !== null,
  )

/** The item at `target`, with the target in it; `null` for none there or a
 * kind none of these is (a Perfil is the Moderação's own). */
export const socialTarget = (
  target: string,
): Effect.Effect<SocialItem | null, FindError, Services> =>
  Effect.flatMap(targetFinder([target]), (find) => find(target))

const notFound = (target: string) =>
  engineError('not_found', `nada encontrado em '${target}'`)

/** The target, when the rule's viewer sees it (her own private item too):
 * what the reads ask. A kind no Curtida or Comentário público is about is
 * `invalid_target`; none there, or unseen, `not_found`. */
export const visibleTarget = (
  rule: Visibility,
  target: string,
  find: (
    target: string,
  ) => Effect.Effect<SocialItem | null, FindError, Services> = socialTarget,
): Effect.Effect<SocialItem, FindError, Services> =>
  Effect.gen(function* () {
    const name = parseTarget(target)
    if (name === null || !REACTABLE_KINDS.some((kind) => kind === name.kind))
      return yield* engineError(
        'invalid_usage',
        `alvo inválido: '${target}' (diary:<id>, list:<id> ou seen:<pessoa>.<filme>)`,
        'invalid_target',
      )
    const item = yield* find(target)
    if (item === null || !rule.canSee(item)) return yield* notFound(target)
    return item
  })

/** A public target the rule's viewer sees: what a Curtida or a Comentário
 * público may be about. Her own private item is `not_found` too. */
export const reactableTarget = (
  rule: Visibility,
  target: string,
): Effect.Effect<SocialItem, FindError, Services> =>
  Effect.filterOrFail(
    visibleTarget(rule, target),
    (item) => item.visibility === 'public',
    () => notFound(target),
  )
