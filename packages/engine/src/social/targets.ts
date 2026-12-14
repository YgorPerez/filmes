// Alvos (#601, map #459): a social item named by `<kind>:<id>`, as the
// Curtidas, the Comentários públicos and the Moderação (#603) name what
// they are about. `diary:2026-11-20-1` is a watch of the Histórico that was
// that entry of the Diário (#1744: it keeps the entry's target),
// `list:0123456789` a Lista, `comment:2026-11-20-1` a Comentário público.
// `seen:beto.tt0000001` is a watched mark (#1678, map #1676): Beto's film in
// his Perfil's "Já viu", the target of every watch of the film that was no
// Diário entry, and `imports:olga.letterboxd.2023-03-12` an import day of
// the Histórico (#1747; both named in `target-names.ts`). Each kind finds its item, with the target in it,
// so the Oculto keyed by target (#603) reaches it through `visibilityFor`.
// A watched mark is public while the film is in her "Já viu" (the switch
// on, a Já visto outside her public Diário); when it goes, the item turns
// private: its reactions stay stored, for her eyes only, and come back
// with the mark.

import { Effect } from 'effect'
import type { DataStore } from '../data/DataStore.ts'
import type { Environment } from '../runtime/Environment.ts'
import type { ResultCache } from '../runtime/ResultCache.ts'
import type { Run } from '../runtime/Run.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { Sqlite, type SqliteError } from '../sqlite/Sqlite.ts'
import { readPersonBySlug } from '../people/people.ts'
import { readFilmList } from './FilmList.ts'
import { findPublicComment } from './comment-file.ts'
import { importDayItem } from './history-day.ts'
import { diaryWatchItems } from './history.ts'
import { importDayTargetParts, watchedTargetParts } from './target-names.ts'
import { watchedFilms } from './watched.ts'
import type { SocialItem, Visibility } from './visibility.ts'

/** The kinds a Curtida or a Comentário público is about. */
const REACTABLE_KINDS = ['diary', 'list', 'seen', 'imports'] as const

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

type Services = DataStore | Environment | Sqlite | ResultCache | Run

/** Whose watch each Diário entry became (#1744). */
const diaryOwners = (ids: readonly string[]) =>
  Effect.map(
    Effect.flatMap(Sqlite, (sqlite) =>
      sqlite.read((db) =>
        db.all(
          `SELECT entry, person FROM watch_notes
            WHERE entry IN (SELECT value FROM json_each(?))`,
          JSON.stringify(ids),
        ),
      ),
    ),
    (rows) =>
      new Map(rows.map((row) => [String(row['entry']), String(row['person'])])),
  )

type FindError = EngineError | SqliteError

const finders: Readonly<
  Record<
    string,
    (id: string) => Effect.Effect<SocialItem | null, FindError, Services>
  >
> = {
  diary: (id) =>
    Effect.flatMap(diaryOwners([id]), (owners) => {
      const owner = owners.get(id)
      return owner === undefined
        ? Effect.succeed(null)
        : Effect.map(
            diaryWatchItems(owner),
            (items) => items.get(`diary:${id}`) ?? null,
          )
    }),
  list: (id) =>
    Effect.map(readFilmList(id), (list) =>
      list === null
        ? null
        : { owner: list.owner, visibility: list.visibility, hidden: false },
    ),
  imports: (id) => {
    const day = importDayTargetParts(`imports:${id}`)
    return day === null
      ? Effect.succeed(null)
      : importDayItem(day.handle, day.id)
  },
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
    // A watch that was a Diário entry: one read of her Histórico each.
    const entries = targets.flatMap((t) => {
      const name = parseTarget(t)
      return name?.kind === 'diary' ? [name.id] : []
    })
    const owners: ReadonlyMap<string, string> =
      entries.length === 0 ? new Map() : yield* diaryOwners(entries)
    const diaries = new Map<string, SocialItem>()
    for (const owner of new Set(owners.values()))
      for (const [target, item] of yield* diaryWatchItems(owner))
        diaries.set(target, item)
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
            : name.kind === 'diary' && owners.has(name.id)
              ? () => Effect.succeed(diaries.get(target) ?? null)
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
        `alvo inválido: '${target}' (diary:<id>, list:<id>, seen:<pessoa>.<filme> ou imports:<pessoa>.<fonte>.<dia>)`,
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
