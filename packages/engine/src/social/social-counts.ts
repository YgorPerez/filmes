// The counts under an entry of the Diário, a Lista or a watched mark (#601,
// map #459; #1678, map #1676): how many Curtidas and Comentários públicos
// the viewer may see, and whether she hearted it. Both from the derived
// tables, through `visibilityFor`. Many targets at once (the Feed's
// posters) read each Pessoa's "Já viu" once.

import { Effect } from 'effect'
import type { DataStore } from '../data/DataStore.ts'
import type { Environment } from '../runtime/Environment.ts'
import type { ResultCache } from '../runtime/ResultCache.ts'
import type { Run } from '../runtime/Run.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'
import { visibleComments } from './comments.ts'
import { targetFinder, visibleTarget } from './targets.ts'
import { visibilityFor, type Viewer, type Visibility } from './visibility.ts'

export interface SocialCountsInput {
  /** `diary:<id>`, `list:<id>` or `seen:<slug>.<film>`, each one the
   * viewer sees. */
  readonly targets: readonly string[]
  readonly viewer: Viewer
}

export interface SocialCount {
  readonly target: string
  readonly hearts: number
  readonly comments: number
  /** Whether the viewer hearted it. */
  readonly hearted: boolean
}

export const countOf = (db: Connection, rule: Visibility, target: string) =>
  Effect.gen(function* () {
    const hearts = (yield* db.all(
      'SELECT person FROM hearts WHERE target = ?',
      target,
    ))
      .map((row) => String(row['person']))
      .filter((person) =>
        rule.canSee({ owner: person, visibility: 'public', hidden: false }),
      )
    return {
      target,
      hearts: hearts.length,
      comments: (yield* visibleComments(db, rule, target)).length,
      hearted: hearts.includes(rule.viewer ?? ''),
    }
  })

/** The counts of each target, in the order given; a target the viewer
 * does not see is `not_found`. */
export const socialCounts = (
  input: SocialCountsInput,
): Effect.Effect<
  readonly SocialCount[],
  EngineError | SqliteError,
  DataStore | Environment | Sqlite | ResultCache | Run
> =>
  Effect.gen(function* () {
    const rule = yield* visibilityFor(input.viewer)
    const find = yield* targetFinder(input.targets)
    yield* Effect.forEach(input.targets, (target) =>
      visibleTarget(rule, target, find),
    )
    const sqlite = yield* Sqlite
    return yield* sqlite.read((db) =>
      Effect.forEach(input.targets, (target) => countOf(db, rule, target)),
    )
  })
