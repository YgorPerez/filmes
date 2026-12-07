// The preview of an Ajuste (#544): before a level is saved, the Pessoa's
// solo top list now and with the new level, so she sees what it moves.
// Nothing is written; the override lives only in the round.

import { Effect } from 'effect'
import type { Level, Link } from '../evidence/strength.ts'
import type { EngineServices } from '../runtime/Engine.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import type { Run } from '../runtime/Run.ts'
import { Sqlite, type SqliteError } from '../sqlite/Sqlite.ts'
import { readConstraints } from '../recommendation/constraints/index.ts'
import { rank, type RecommendedFilm } from '../recommendation/recommend.ts'
import { resolvePerson } from './people.ts'

export interface AdjustmentPreviewInput {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  readonly link: Link
  /** The level she is about to choose. */
  readonly level: Level
  /** How long each list is; `PREVIEW_SIZE` by default. */
  readonly count?: number
}

/** Her solo top 10, the lists the Pessoa page shows. */
export const PREVIEW_SIZE = 10

/** A film of one of the two lists. `change` is `out` on a film of `now`
 * that is not in `after`, `in` on a film of `after` not in `now`. */
export interface AdjustmentPreviewFilm {
  readonly position: number
  readonly id: string
  readonly title: string
  readonly year: number | null
  readonly change: 'in' | 'out' | null
}

export interface AdjustmentPreview {
  readonly person: string
  readonly link: Link
  /** Her saved level for the link (`normal` without an Ajuste). */
  readonly from: Level
  readonly level: Level
  /** Her solo top `count`, as it is. */
  readonly now: ReadonlyArray<AdjustmentPreviewFilm>
  /** The same, with the new level. */
  readonly after: ReadonlyArray<AdjustmentPreviewFilm>
}

const marked = (
  films: ReadonlyArray<RecommendedFilm>,
  other: ReadonlyArray<RecommendedFilm>,
  change: 'in' | 'out',
): AdjustmentPreviewFilm[] => {
  const ids = new Set(other.map((f) => f.id))
  return films.map((f) => ({
    position: f.position,
    id: f.id,
    title: f.title,
    year: f.year,
    change: ids.has(f.id) ? null : change,
  }))
}

/** Her solo Recomendação with and without the new level, without writing
 * the Ajuste. The Regra and the Ajuste's rule are the usual ones. */
export const previewAdjustment = (
  input: AdjustmentPreviewInput,
): Effect.Effect<
  AdjustmentPreview,
  EngineError | SqliteError,
  EngineServices | Run
> =>
  Effect.gen(function* () {
    const person = yield* resolvePerson(input.person)
    const from =
      person.adjustments.find((a) => a.link === input.link)?.level ?? 'normal'
    const options = {
      attendees: [person.slug],
      count: input.count ?? PREVIEW_SIZE,
      // What a Sessão of hers would show: the films she saw stay out (#996).
      constraints: yield* readConstraints({ unseen: true }),
    }
    const [now, after] = yield* (yield* Sqlite).read((db) =>
      Effect.all([
        rank(db, options),
        rank(db, {
          ...options,
          adjustment: {
            person: person.slug,
            link: input.link,
            level: input.level,
          },
        }),
      ]),
    )
    return {
      person: person.slug,
      link: input.link,
      from,
      level: input.level,
      now: marked(now.films, after.films, 'out'),
      after: marked(after.films, now.films, 'in'),
    }
  })
