// The page of a watched mark (#1678, map #1676), `/u/<slug>/viu/<tconst>`:
// her film from the Perfil's "Já viu", with her Nota and the Sessão nights,
// the Curtidas and comments on it (`seen:<slug>.<tconst>`, `targets.ts`)
// and whether the viewer hearted it.

import { Effect } from 'effect'
import type { DataStore } from '../data/DataStore.ts'
import { readPersonBySlug } from '../people/people.ts'
import type { Environment } from '../runtime/Environment.ts'
import type { ResultCache } from '../runtime/ResultCache.ts'
import type { Run } from '../runtime/Run.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { Sqlite, type SqliteError } from '../sqlite/Sqlite.ts'
import { countOf } from './social-counts.ts'
import { watchedTarget } from './target-names.ts'
import {
  hiddenNotice,
  visibilityFor,
  type HiddenNotice,
  type Viewer,
} from './visibility.ts'
import { profileWatchedMarks, type WatchedMark } from './watched.ts'

export interface WatchedMarkInput {
  readonly handle: string
  readonly film: string
  readonly viewer: Viewer
}

/** A watched mark as its page shows it. */
export interface WatchedMarkPage extends WatchedMark {
  /** Her slug and name. */
  readonly handle: string
  readonly name: string
  /** `seen:<slug>.<film>`, what a Curtida, a comment or a Denúncia names. */
  readonly target: string
  readonly hearts: number
  readonly comments: number
  /** Whether the viewer hearted it. */
  readonly hearted: boolean
  /** Only when an admin hid it (#603): the notice she and the admins see. */
  readonly hidden?: HiddenNotice
}

/** One film of her "Já viu", for its own page: her Nota, the nights and
 * the reactions the viewer may see. A Perfil or a film the viewer does not
 * see there (the switch off, a film only in her Diário, an Oculto mark of
 * someone else's) is `not_found`, like the Perfil. */
export const watchedMark = (
  input: WatchedMarkInput,
): Effect.Effect<
  WatchedMarkPage,
  EngineError | SqliteError,
  DataStore | Environment | Sqlite | ResultCache | Run
> =>
  Effect.gen(function* () {
    const rule = yield* visibilityFor(input.viewer)
    const films = yield* profileWatchedMarks(rule, input.handle)
    const found = films.find((film) => film.film === input.film)
    const target = watchedTarget(input.handle, input.film)
    if (
      found === undefined ||
      !rule.canSee({
        owner: input.handle,
        visibility: 'public',
        hidden: false,
        target,
      })
    )
      return yield* engineError(
        'not_found',
        `'${input.handle}' não mostra '${input.film}' como visto`,
      )
    const name = yield* readPersonBySlug(input.handle).pipe(
      Effect.map((person) => person.name),
      Effect.orElseSucceed(() => input.handle),
    )
    const counts = yield* (yield* Sqlite).read((db) =>
      countOf(db, rule, target),
    )
    return {
      ...found,
      handle: input.handle,
      name,
      ...counts,
      ...hiddenNotice(rule, target),
    }
  })
